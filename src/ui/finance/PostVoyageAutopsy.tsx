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
  fmtEur,
  fmtNum,
  fmtSignedEur,
} from '../primitives';
import {
  AUTOPSY_SAMPLE_NOTE_TR,
  computePostVoyageAutopsy,
  type VarianceDriverId,
  type VarianceStep,
  type VoyageFinancialSnapshot,
} from '../../engines/finance/variance';
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding, useOnPage } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { StepsPicture } from '../../screens/horizon/Picture';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

function localizeVarianceDriver(id: VarianceDriverId, fallbackTr: string, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return fallbackTr;
  switch (id) {
    case 'load_volume':
      return pickLocaleText({ tr: fallbackTr, en: 'Load (pax volume)', el: 'Όγκος επιβατών', fr: 'Volume passagers' }, locale);
    case 'fare_mix':
      return pickLocaleText({ tr: fallbackTr, en: 'Fare / ticket mix', el: 'Ναύλος / μείγμα', fr: 'Tarif / mix billet' }, locale);
    case 'fuel_volume':
      return pickLocaleText({ tr: fallbackTr, en: 'Fuel volume (speed/sea)', el: 'Όγκος καυσίμων', fr: 'Volume carburant' }, locale);
    case 'fuel_price':
      return pickLocaleText({ tr: fallbackTr, en: 'Fuel unit price', el: 'Τιμή καυσίμου', fr: 'Prix unitaire carburant' }, locale);
    case 'delay':
      return pickLocaleText({ tr: fallbackTr, en: 'Delay / standby', el: 'Καθυστέρηση / αναμονή', fr: 'Retard / attente' }, locale);
    case 'weather':
      return pickLocaleText({ tr: fallbackTr, en: 'Weather / cancellation', el: 'Καιρός / ακυρώσεις', fr: 'Météo / annulation' }, locale);
    case 'fx':
      return pickLocaleText({ tr: fallbackTr, en: 'FX variance', el: 'Συναλλαγματική διαφορά', fr: 'Écart de change' }, locale);
    case 'other':
      return pickLocaleText({ tr: fallbackTr, en: 'Other voyage costs', el: 'Λοιπά έξοδα πλου', fr: 'Autres frais de voyage' }, locale);
  }
}

export const PostVoyageAutopsy: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const opt = ctx.evalBundle.optimization;
  const paxCap = ctx.vessel?.paxCapacity ?? 449;
  const planPax = Math.round(paxCap * 2 * (ctx.params.expectedLoadFactorPct / 100));
  const planFuelTons = Number((opt.fuelPerRoundTripKg / 1000).toFixed(2));
  const planOther = Math.round(
    (opt.dailyPortDuesEur + opt.dailyEtsCarbonCostEur) / Math.max(1, opt.recommendedDailyRoundTrips)
  );

  const plan: VoyageFinancialSnapshot = useMemo(
    () => ({
      passengers: planPax,
      netFareEur: ctx.commercial.weightedNetTicketYieldEur,
      fuelTons: planFuelTons,
      fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
      delayCostEur: 0,
      weatherCostEur: 0,
      fxCostEur: 0,
      otherCostEur: planOther,
    }),
    [planPax, ctx.commercial.weightedNetTicketYieldEur, planFuelTons, ctx.params.fuelPriceEurPerTon, planOther]
  );

  // What really happened is only what someone writes; every line left alone follows the plan.
  const [written, setWritten] = useState<Partial<VoyageFinancialSnapshot>>({});
  const actual: VoyageFinancialSnapshot = useMemo(() => ({ ...plan, ...written }), [plan, written]);
  const write = (line: keyof VoyageFinancialSnapshot) => (value: number) => setWritten((w) => ({ ...w, [line]: value }));

  const result = useMemo(() => computePostVoyageAutopsy(plan, actual), [plan, actual]);
  const say = COMPANY_FINDINGS[locale].autopsy;
  const onPage = useOnPage();
  const biggest = [...result.steps].sort((a, b) => Math.abs(b.deltaEur) - Math.abs(a.deltaEur))[0];
  const gap = fmtEur(Math.abs(result.totalVarianceEur));
  useFinding(
    Object.keys(written).length === 0
      ? { title: say.ask, lead: say.plan(fmtSignedEur(result.planProfitEur)) }
      : {
          title: result.totalVarianceCents === 0 ? say.even : result.totalVarianceEur < 0 ? say.less(gap) : say.more(gap),
          lead: biggest && biggest.deltaEur !== 0 ? say.biggest(localizeVarianceDriver(biggest.id, biggest.labelTr, locale), fmtSignedEur(biggest.deltaEur)) : say.plan(fmtSignedEur(result.planProfitEur)),
        }
  );
  const noteText = pickLocaleText(
    {
      tr: AUTOPSY_SAMPLE_NOTE_TR,
      en: 'Plan figures derive from the active voyage model; enter your realized voyage actuals below for cent-exact P&L reconciliation.',
      el: 'Οι τιμές σχεδίου προέρχονται από το ενεργό μοντέλο δρομολογίου· εισαγάγετε τα πραγματικά στοιχεία παρακάτω.',
      fr: 'Les valeurs planifiées proviennent du modèle de voyage actif ; saisissez vos réalisations ci-dessous pour un rapprochement au centime.',
    },
    locale
  );

  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'Sefer Sonrası Kâr-Zarar Otopsisi',
        en: 'Post-Voyage P&L Variance Autopsy',
        el: 'Μετα-Ταξιδιωτική Ανάλυση Αποκλίσεων Κερδών-Ζημιών',
        fr: 'Autopsie d’écarts P&L post-voyage',
      },
      locale
    ),
    now,
    78
  );

  const summaryEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Kuruşu kuruşuna varyans uzlaşımı',
        en: 'Cent-exact variance reconciliation',
        el: 'Ακριβής συμφωνία αποκλίσεων έως το λεπτό',
        fr: 'Rapprochement des écarts au centime près',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Plan kâr + Σ(8 varyans sürücüsü) = Gerçekleşen kâr (sapma = 0,00 €)',
        en: 'Plan profit + Σ(8 variance drivers) = Actual profit (residual = 0.00 €)',
        el: 'Κέρδος σχεδίου + Σ(8 παράγοντες απόκλισης) = Πραγματικό κέρδος (σφάλμα = 0,00 €)',
        fr: 'Profit planifié + Σ(8 facteurs d’écart) = Profit réel (écart = 0,00 €)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Planlanan sefer kârı', en: 'Planned voyage profit', el: 'Σχεδιασμένο κέρδος πλου', fr: 'Profit planifié' }, locale),
        value: `${fmtNum(result.planProfitEur, 2)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Gerçekleşen sefer kârı', en: 'Actual voyage profit', el: 'Πραγματικό κέρδος πλου', fr: 'Profit réalisé' }, locale),
        value: `${fmtNum(result.actualProfitEur, 2)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Toplam varyans', en: 'Total variance', el: 'Συνολική απόκλιση', fr: 'Écart total' }, locale),
        value: `${result.totalVarianceEur >= 0 ? '+' : '−'}${fmtNum(Math.abs(result.totalVarianceEur), 2)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Uzlaşım farkı (sent)', en: 'Reconciliation diff (cents)', el: 'Διαφορά συμφωνίας (λεπτά)', fr: 'Écart de rapprochement (centimes)' }, locale),
        value: result.reconciliationDiffCents,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Doğrulama', en: 'Verification', el: 'Επαλήθευση', fr: 'Vérification' }, locale),
    resultValue:
      result.reconciliationDiffCents === 0
        ? pickLocaleText(
            { tr: 'Tam uzlaşım (0 sent)', en: 'Exact reconciliation (0 cents)', el: 'Πλήρης συμφωνία (0 λεπτά)', fr: 'Rapprochement exact (0 ct)' },
            locale
          )
        : pickLocaleText({ tr: 'Sapma var', en: 'Residual detected', el: 'Υπάρχει απόκλιση', fr: 'Écart détecté' }, locale),
    basisTr: noteText,
  };

  const bars = [
    {
      label: pickLocaleText({ tr: 'Plan', en: 'Plan', el: 'Σχέδ.', fr: 'Plan' }, locale),
      lo: 0,
      hi: result.planProfitEur,
      val: result.planProfitEur,
      kind: 'total' as const,
    },
    ...result.steps.map((s) => ({
      label: localizeVarianceDriver(s.id, s.labelTr, locale).split(' ')[0],
      lo: Math.min(s.startEur, s.endEur),
      hi: Math.max(s.startEur, s.endEur),
      val: s.deltaEur,
      kind: s.deltaEur >= 0 ? ('pos' as const) : ('neg' as const),
    })),
    {
      label: pickLocaleText({ tr: 'Gerç.', en: 'Act.', el: 'Πραγμ.', fr: 'Réel' }, locale),
      lo: 0,
      hi: result.actualProfitEur,
      val: result.actualProfitEur,
      kind: 'total' as const,
    },
  ];
  const minVal = Math.min(0, ...bars.map((b) => b.lo));
  const maxVal = Math.max(1, ...bars.map((b) => b.hi));
  const W = 360;
  const H = 132;
  const toY = (v: number) => H - 22 - ((v - minVal) / Math.max(1, maxVal - minVal)) * (H - 34);
  const bw = (W - 20) / bars.length;

  return (
    <ScreenRoot testId="screen-autopsy">
      <Section
        title={t('ui.postVoyageAutopsyTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Bütçe ile gerçekleşen arasındaki her kuruşu sürücülerine ayırır',
            en: 'Decomposes every cent between budget and actuals into explicit drivers',
            el: 'Αναλύει κάθε λεπτό διαφοράς μεταξύ προϋπολογισμού και πραγματικού αποτελέσματος',
            fr: 'Décompose chaque centime entre budget et réalisé selon ses facteurs',
          },
          locale
        )}
        right={
          <Pill tone={result.reconciliationDiffCents === 0 ? 'ok' : 'risk'}>
            {result.reconciliationDiffCents === 0
              ? pickLocaleText({ tr: '0 sent sapma', en: '0 cent drift', el: '0 λεπτά απόκλιση', fr: '0 ct d’écart' }, locale)
              : pickLocaleText({ tr: 'Fark var', en: 'Drift detected', el: 'Απόκλιση', fr: 'Écart détecté' }, locale)}
          </Pill>
        }
      >
        <Note>{noteText}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText({ tr: 'Gerçekleşen yolcu (gidiş-dönüş)', en: 'Actual passengers (round-trip)', el: 'Πραγματικοί επιβάτες (μετ’ επιστρ.)', fr: 'Passagers réels (aller-retour)' }, locale)}
            value={actual.passengers}
            min={0}
            onChange={write('passengers')}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Gerçekleşen net bilet (€)', en: 'Actual net fare (€)', el: 'Πραγματικός καθαρός ναύλος (€)', fr: 'Tarif net réel (€)' }, locale)}
            value={actual.netFareEur}
            min={0}
            step={0.5}
            onChange={write('netFareEur')}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Gerçekleşen yakıt (ton)', en: 'Actual fuel burn (t)', el: 'Πραγματική κατανάλωση (τόνοι)', fr: 'Carburant réel (t)' }, locale)}
            value={actual.fuelTons}
            min={0}
            step={0.05}
            onChange={write('fuelTons')}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Gerçekleşen yakıt fiyatı (€/t)', en: 'Actual fuel price (€/t)', el: 'Πραγματική τιμή καυσίμου (€/t)', fr: 'Prix carburant réel (€/t)' }, locale)}
            value={actual.fuelPriceEurPerTon}
            min={0}
            step={10}
            onChange={write('fuelPriceEurPerTon')}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Gecikme / bekleme (€)', en: 'Delay / standby (€)', el: 'Καθυστέρηση / αναμονή (€)', fr: 'Retard / attente (€)' }, locale)}
            value={actual.delayCostEur}
            min={0}
            step={20}
            onChange={write('delayCostEur')}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Hava / iptal maliyeti (€)', en: 'Weather / cancellation (€)', el: 'Κόστος καιρού / ακύρωσης (€)', fr: 'Coût météo / annulation (€)' }, locale)}
            value={actual.weatherCostEur}
            min={0}
            step={20}
            onChange={write('weatherCostEur')}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Kur farkı maliyeti (€)', en: 'FX variance cost (€)', el: 'Κόστος συναλλαγματικής διαφοράς (€)', fr: 'Coût d’écart de change (€)' }, locale)}
            value={actual.fxCostEur}
            step={10}
            onChange={write('fxCostEur')}
          />
        </div>
      </Section>

      <Section title={t('ui.varianceWaterfallTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'Planlanan sefer kârı', en: 'Planned voyage profit', el: 'Σχεδιασμένο κέρδος', fr: 'Profit planifié' }, locale),
                value: `${fmtNum(result.planProfitEur, 2)} €`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Gerçekleşen sefer kârı', en: 'Actual voyage profit', el: 'Πραγματικό κέρδος', fr: 'Profit réalisé' }, locale),
                value: `${fmtNum(result.actualProfitEur, 2)} €`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Net sapma (Δ)', en: 'Net variance (Δ)', el: 'Καθαρή απόκλιση (Δ)', fr: 'Écart net (Δ)' }, locale),
                value: `${result.totalVarianceEur >= 0 ? '+' : '−'}${fmtNum(Math.abs(result.totalVarianceEur), 2)} €`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Gelir gerçekleşmesi', en: 'Realized revenue', el: 'Πραγματοποιηθέντα έσοδα', fr: 'Revenu réalisé' }, locale),
                value: fmtEur(result.actualRevenueEur),
                sub: `${pickLocaleText({ tr: 'Plan', en: 'Plan', el: 'Σχέδιο', fr: 'Plan' }, locale)}: ${fmtEur(result.planRevenueEur)}`,
              },
            ]}
          />
          {onPage ? (
            <StepsPicture
              label={t('ui.varianceChartAria')}
              steps={[
                { id: 'plan', name: pickLocaleText({ tr: 'Planlanan sefer kârı', en: 'Planned voyage profit', el: 'Σχεδιασμένο κέρδος', fr: 'Profit planifié' }, locale), from: 0, to: result.planProfitEur, whole: true, said: fmtSignedEur(result.planProfitEur) },
                ...result.steps.map((s) => ({ id: s.id, name: localizeVarianceDriver(s.id, s.labelTr, locale), from: s.startEur, to: s.endEur, whole: false, said: fmtSignedEur(s.deltaEur) })),
                { id: 'actual', name: pickLocaleText({ tr: 'Gerçekleşen sefer kârı', en: 'Actual voyage profit', el: 'Πραγματικό κέρδος', fr: 'Profit réalisé' }, locale), from: 0, to: result.actualProfitEur, whole: true, said: fmtSignedEur(result.actualProfitEur) },
              ]}
            />
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="cx-chart"
              role="img"
              aria-label={t('ui.varianceChartAria')}
              style={{ background: 'var(--cx-panel)', border: '1px solid var(--cx-line)', borderRadius: 8 }}
            >
              <line x1="10" y1={toY(0)} x2={W - 10} y2={toY(0)} stroke="rgba(180,153,111,0.35)" />
              {bars.map((b, i) => {
                const x = 10 + i * bw + 3;
                const yTop = toY(b.hi);
                const h = Math.max(2, toY(b.lo) - yTop);
                const fill = b.kind === 'total' ? '#0c539b' : b.kind === 'pos' ? '#4f9d7a' : '#c4533d';
                return (
                  <g key={i}>
                    <rect x={x} y={yTop} width={Math.max(6, bw - 6)} height={h} fill={fill} rx="2" />
                    <text x={x + (bw - 6) / 2} y={H - 6} textAnchor="middle" fontSize="7.2" fill="#a9b0b5">
                      {b.label.slice(0, 6)}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
          <FreshnessBadge provenance={prov} evidence={summaryEvidence} />
        </div>
      </Section>

      <Section title={t('ui.lineVarianceBreakdown')}>
        <DataTable<VarianceStep>
          testId="autopsy-steps-table"
          columns={[
            {
              key: 'lbl',
              headerTr: pickLocaleText({ tr: 'Sürücü', en: 'Driver', el: 'Παράγοντας', fr: 'Facteur' }, locale),
              widthPct: 44,
              render: (s) => localizeVarianceDriver(s.id, s.labelTr, locale),
            },
            {
              key: 'd',
              headerTr: pickLocaleText({ tr: 'Etki (€)', en: 'Impact (€)', el: 'Επίδραση (€)', fr: 'Impact (€)' }, locale),
              numeric: true,
              widthPct: 28,
              render: (s) => (
                <span style={{ color: s.deltaEur >= 0 ? 'var(--cx-ok)' : 'var(--cx-risk)', fontWeight: 600 }}>
                  {s.deltaEur >= 0 ? '+' : '−'}
                  {fmtNum(Math.abs(s.deltaEur), 2)} €
                </span>
              ),
            },
            {
              key: 'end',
              headerTr: pickLocaleText({ tr: 'Kümülatif', en: 'Cumulative', el: 'Σωρευτικό', fr: 'Cumulé' }, locale),
              numeric: true,
              widthPct: 28,
              render: (s) => fmtSignedEur(s.endEur),
            },
          ]}
          rows={result.steps}
          rowKey={(s) => s.id}
          rowProvenance={() => prov}
          rowEvidence={(s) => {
            const drvLabel = localizeVarianceDriver(s.id, s.labelTr, locale);
            return {
              titleTr: `${drvLabel} — ${pickLocaleText({ tr: 'sapma hesabı', en: 'variance calculation', el: 'υπολογισμός απόκλισης', fr: 'calcul d’écart' }, locale)}`,
              formulaTr: locale === 'tr' ? s.formulaTr : s.formulaTr.replace(/\bton\b/g, 't'),
              inputs: [
                {
                  labelTr: pickLocaleText({ tr: 'Başlangıç kârı', en: 'Starting profit', el: 'Αρχικό κέρδος', fr: 'Profit initial' }, locale),
                  value: `${fmtNum(s.startEur, 2)} €`,
                },
                {
                  labelTr: pickLocaleText({ tr: 'Etki', en: 'Impact', el: 'Επίδραση', fr: 'Impact' }, locale),
                  value: `${s.deltaEur >= 0 ? '+' : '−'}${fmtNum(Math.abs(s.deltaEur), 2)} €`,
                },
              ],
              resultLabelTr: pickLocaleText({ tr: 'Adım sonrası kümülatif', en: 'Cumulative after step', el: 'Σωρευτικό μετά το βήμα', fr: 'Cumul après étape' }, locale),
              resultValue: `${fmtNum(s.endEur, 2)} €`,
            };
          }}
        />
      </Section>
    </ScreenRoot>
  );
};
