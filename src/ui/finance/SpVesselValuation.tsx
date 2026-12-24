import React, { useMemo, useState } from 'react';
import { useBaseCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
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
import { SP_VALUATION_NOTE_TR, evaluateSpValuation } from '../../engines/finance/spValuation';
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { fmtLocaleEur } from '../../screens/screenLocale';

export const SpVesselValuation: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const v = ctx.vessel;
  const currentYear = now.getFullYear();
  const initialAge = v && v.yearBuilt > 0 ? Math.max(0, currentYear - v.yearBuilt) : 18;

  const firstAge = Math.min(40, initialAge);
  const firstLdt = v ? Math.max(120, Math.round(v.grossTonnage * 0.65)) : 280;

  const [newbuildEqEur, setNewbuildEqEur] = useState<number>(11800000);
  const [vesselAge, setVesselAge] = useState<number>(firstAge);
  const [economicLife, setEconomicLife] = useState<number>(40);
  const [ldtTons, setLdtTons] = useState<number>(firstLdt);
  const [scrapEurPerLdt, setScrapEurPerLdt] = useState<number>(480);
  const [marketCycle, setMarketCycle] = useState<number>(1.0);
  const [remCharterYears, setRemCharterYears] = useState<number>(3);
  const [contractDailyEur, setContractDailyEur] = useState<number>(5800);
  const [marketDailyEur, setMarketDailyEur] = useState<number>(5000);
  const [discountRatePct, setDiscountRatePct] = useState<number>(9.5);

  const result = useMemo(
    () =>
      evaluateSpValuation({
        newbuildEquivalentEur: newbuildEqEur,
        vesselAgeYears: vesselAge,
        economicLifeYears: economicLife,
        ldtTons,
        scrapEurPerLdt,
        marketCycleFactor: marketCycle,
        remainingCharterYears: remCharterYears,
        contractDailyCharterEur: contractDailyEur,
        marketDailyCharterEur: marketDailyEur,
        charterDaysPerYear: ctx.commercial.operatingDaysPerYear,
        discountRatePct,
      }),
    [
      newbuildEqEur,
      vesselAge,
      economicLife,
      ldtTons,
      scrapEurPerLdt,
      marketCycle,
      remCharterYears,
      contractDailyEur,
      marketDailyEur,
      ctx.commercial.operatingDaysPerYear,
      discountRatePct,
    ]
  );

  const say = COMPANY_FINDINGS[locale].valuation;
  // An age or weight nobody knows gives no value; the numbers the fields open with are only a place to start.
  const known = Boolean(v && (v.yearBuilt > 0 || vesselAge !== firstAge) && (v.grossTonnage > 0 || ldtTons !== firstLdt));
  useFinding(!known ? { title: say.ask, lead: say.unknown } : { title: say.worth(fmtLocaleEur(result.charterFreeValueEur, locale)), lead: say.charter(fmtLocaleEur(result.charterAttachedValueEur, locale)) });

  const valuationNote = pickLocaleText(
    {
      tr: SP_VALUATION_NOTE_TR,
      en: 'Newbuild replacement value, age depreciation curve, scrap floor, and charter rates are CAELUS valuation assumptions — not a substitute for an independent broker certificate.',
      el: 'Η αξία αντικατάστασης νεότευκτου, η καμπύλη απόσβεσης ηλικίας, το δάπεδο διάλυσης και τα ναύλα είναι παραδοχές CAELUS — δεν υποκαθιστούν εκτίμηση ναυλομεσίτη.',
      fr: 'La valeur à neuf équivalente, la courbe d’amortissement, le plancher ferraille et les taux d’affrètement sont des hypothèses CAELUS — ne remplace pas une expertise courtier.',
    },
    locale
  );

  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'S&P İkinci El Değerleme Modeli',
        en: 'S&P Secondhand Vessel Valuation Model',
        el: 'Μοντέλο Αποτίμησης Μεταχειρισμένου Πλοίου S&P',
        fr: 'Modèle de valorisation S&P navire d’occasion',
      },
      locale
    ),
    now,
    58
  );

  const yrUnit = pickLocaleText({ tr: 'yıl', en: 'yr', el: 'έτη', fr: 'ans' }, locale);

  const valEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Charter-Free vs Charter-Attached S&P değerlemesi',
        en: 'Charter-Free vs Charter-Attached S&P valuation',
        el: 'Αποτίμηση S&P Charter-Free έναντι Charter-Attached',
        fr: 'Valorisation S&P Charter-Free vs Charter-Attached',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Charter-Attached = Charter-Free + Σ [(Sözleşme − Piyasa) × Gün] / (1 + r)^t',
        en: 'Charter-Attached = Charter-Free + Σ [(Contract − Market) × Days] / (1 + r)^t',
        el: 'Charter-Attached = Charter-Free + Σ [(Σύμβαση − Αγορά) × Ημέρες] / (1 + r)^t',
        fr: 'Charter-Attached = Charter-Free + Σ [(Contrat − Marché) × Jours] / (1 + r)^t',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Gemi', en: 'Vessel', el: 'Πλοίο', fr: 'Navire' }, locale),
        value: v
          ? `${v.name} (${pickLocaleText({ tr: 'İnşa', en: 'Built', el: 'Ναυπ.', fr: 'Construit' }, locale)} ${v.yearBuilt > 0 ? v.yearBuilt : '—'})`
          : pickLocaleText(
              { tr: 'Gemi seçilmedi (varsayım yaş)', en: 'No vessel selected (assumed age)', el: 'Χωρίς επιλεγμένο πλοίο (υποθετική ηλικία)', fr: 'Aucun navire sélectionné (âge supposé)' },
              locale
            ),
      },
      {
        labelTr: pickLocaleText({ tr: 'Yeni inşa eşdeğeri', en: 'Newbuild equivalent', el: 'Ισοδύναμο νεότευκτου', fr: 'Équivalent neuf' }, locale),
        value: fmtEur(newbuildEqEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Yaş / Ekonomik ömür', en: 'Age / Economic life', el: 'Ηλικία / Οικονομική ζωή', fr: 'Âge / Vie économique' }, locale),
        value: `${vesselAge} / ${economicLife} ${yrUnit} (${pickLocaleText({ tr: 'faktör', en: 'factor', el: 'συντ.', fr: 'facteur' }, locale)} ${fmtNum(result.ageDepreciationFactor, 3)})`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Hurda tabanı (LDT × €/LDT)', en: 'Scrap floor (LDT × €/LDT)', el: 'Δάπεδο διάλυσης (LDT × €/LDT)', fr: 'Plancher ferraille (LDT × €/LDT)' }, locale),
        value: fmtEur(result.scrapValueEur),
      },
      {
        labelTr: pickLocaleText({ tr: 'Günlük charter farkı', en: 'Daily charter spread', el: 'Ημερήσια διαφορά ναύλου', fr: 'Écart journalier d’affrètement' }, locale),
        value: fmtSignedEur(contractDailyEur - marketDailyEur),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Charter-Attached değer', en: 'Charter-Attached value', el: 'Αξία Charter-Attached', fr: 'Valeur Charter-Attached' }, locale),
    resultValue: `${fmtEur(result.charterAttachedValueEur)} (${result.premiumPct >= 0 ? '+' : ''}${fmtPct(result.premiumPct, 1)})`,
    basisTr: valuationNote,
  };

  return (
    <ScreenRoot testId="screen-valuation">
      <Section
        title={t('ui.spVesselValuationTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Charter-Free (boş) ve Charter-Attached (sözleşmeli) piyasa değeri kıyaslaması',
            en: 'Charter-Free vs Charter-Attached market value comparison',
            el: 'Σύγκριση αγοραίας αξίας Charter-Free και Charter-Attached',
            fr: 'Comparaison valeur de marché Charter-Free et Charter-Attached',
          },
          locale
        )}
        right={
          <Pill tone={result.charterPremiumPvEur >= 0 ? 'ok' : 'warn'}>
            {t('ui.charterLabel')}{' '}
            {result.charterPremiumPvEur >= 0
              ? pickLocaleText({ tr: 'primi', en: 'premium', el: 'πριμ', fr: 'prime' }, locale)
              : pickLocaleText({ tr: 'iskontosu', en: 'discount', el: 'έκπτωση', fr: 'décote' }, locale)}{' '}
            {fmtPct(Math.abs(result.premiumPct), 1)}
          </Pill>
        }
      >
        <Note>{valuationNote}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText({ tr: 'Yeni inşa eşdeğeri (€)', en: 'Newbuild equivalent (€)', el: 'Ισοδύναμο νεότευκτου (€)', fr: 'Équivalent neuf (€)' }, locale)}
            value={newbuildEqEur}
            min={500000}
            step={250000}
            onChange={setNewbuildEqEur}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Gemi yaşı (yıl)', en: 'Vessel age (yr)', el: 'Ηλικία πλοίου (έτη)', fr: 'Âge du navire (ans)' }, locale)}
            value={vesselAge}
            min={0}
            max={50}
            onChange={setVesselAge}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Ekonomik ömür (yıl)', en: 'Economic life (yr)', el: 'Οικονομική ζωή (έτη)', fr: 'Vie économique (ans)' }, locale)}
            value={economicLife}
            min={15}
            max={50}
            onChange={setEconomicLife}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Hafif gemi (LDT)', en: 'Lightship (LDT)', el: 'Άφορτο εκτόπισμα (LDT)', fr: 'Déplacement lège (LDT)' }, locale)}
            value={ldtTons}
            min={50}
            step={10}
            onChange={setLdtTons}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Hurda (€/LDT)', en: 'Scrap (€/LDT)', el: 'Διάλυση (€/LDT)', fr: 'Ferraille (€/LDT)' }, locale)}
            value={scrapEurPerLdt}
            min={100}
            step={20}
            onChange={setScrapEurPerLdt}
          />
          <NumberField
            label={pickLocaleText({ tr: 'İskonto oranı (%)', en: 'Discount rate (%)', el: 'Επιτόκιο προεξόφλησης (%)', fr: 'Taux d’actualisation (%)' }, locale)}
            value={discountRatePct}
            min={2}
            max={25}
            step={0.5}
            onChange={setDiscountRatePct}
          />
        </div>
        <SliderField
          label={pickLocaleText({ tr: 'Piyasa döngüsü çarpanı', en: 'Market cycle multiplier', el: 'Πολλαπλασιαστής κύκλου αγοράς', fr: 'Multiplicateur de cycle marché' }, locale)}
          value={marketCycle}
          min={0.75}
          max={1.25}
          step={0.05}
          format={(x) => `${fmtNum(x, 2)}×`}
          onChange={setMarketCycle}
        />
        <SliderField
          label={pickLocaleText({ tr: 'Kalan charter süresi', en: 'Remaining charter tenor', el: 'Υπολειπόμενη διάρκεια ναύλωσης', fr: 'Durée résiduelle affrètement' }, locale)}
          value={remCharterYears}
          min={0}
          max={10}
          step={0.5}
          unit={yrUnit}
          onChange={setRemCharterYears}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText({ tr: 'Sözleşme günlük (€/gün)', en: 'Contract daily rate (€/d)', el: 'Συμβατικό ημερήσιο (€/ημ.)', fr: 'Taux contrat (€/j)' }, locale)}
            value={contractDailyEur}
            min={0}
            step={200}
            onChange={setContractDailyEur}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Piyasa günlük (€/gün)', en: 'Market daily rate (€/d)', el: 'Ημερήσιο αγοράς (€/ημ.)', fr: 'Taux marché (€/j)' }, locale)}
            value={marketDailyEur}
            min={0}
            step={200}
            onChange={setMarketDailyEur}
          />
        </div>
      </Section>

      <Section title={t('ui.valuationOutputTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'Charter-Free (boş değer)', en: 'Charter-Free value', el: 'Αξία Charter-Free', fr: 'Valeur Charter-Free' }, locale),
                value: fmtEur(result.charterFreeValueEur),
              },
              {
                labelTr: pickLocaleText({ tr: 'Charter-Attached (sözleşmeli)', en: 'Charter-Attached value', el: 'Αξία Charter-Attached', fr: 'Valeur Charter-Attached' }, locale),
                value: fmtEur(result.charterAttachedValueEur),
                sub: `${pickLocaleText({ tr: 'Fark', en: 'Delta', el: 'Διαφορά', fr: 'Écart' }, locale)}: ${fmtSignedEur(result.charterPremiumPvEur)}`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Hurda (demolition) tabanı', en: 'Demolition scrap floor', el: 'Δάπεδο διάλυσης (scrap)', fr: 'Plancher démolition' }, locale),
                value: fmtEur(result.scrapValueEur),
              },
              {
                labelTr: pickLocaleText({ tr: 'Charter sonu tahmini boş değer', en: 'Projected Charter-Free at expiry', el: 'Εκτιμώμενη Charter-Free στη λήξη', fr: 'Charter-Free estimée à l’échéance' }, locale),
                value: fmtEur(result.charterFreeAtExpiryEur),
                sub: pickLocaleText(
                  { tr: `${remCharterYears} yıl sonra`, en: `in ${remCharterYears} yr`, el: `σε ${remCharterYears} έτη`, fr: `dans ${remCharterYears} ans` },
                  locale
                ),
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={valEvidence} />
        </div>
      </Section>
    </ScreenRoot>
  );
};
