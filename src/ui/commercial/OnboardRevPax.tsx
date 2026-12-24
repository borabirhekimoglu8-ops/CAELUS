import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ProofTooltip,
  ScreenRoot,
  Section,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import {
  EXISTING_MODEL_ANCILLARY_PER_PAX_EUR,
  ONBOARD_ASSUMPTION_LABEL_TR,
  ONBOARD_ASSUMPTION_NOTE_TR,
  ONBOARD_ITEMS,
  computeOnboard,
  defaultOnboardAssumptions,
  onboardBySegment,
  optimizeOnboard,
  type OnboardAssumptions,
  type OnboardItemId,
  type OnboardItemRow,
  type OnboardSegmentRow,
  type OptimizedItem,
} from '../../engines/commercial/onboard';
import { computeSegments, defaultSegmentWeights } from '../../engines/commercial/segments';
import { REL_REFERENCE, calcProv } from '../../screens/commercial/shared';
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding } from '../../screens/finding';
import { SALES_FINDINGS } from '../../screens/salesFindings';
import { fmtLocaleEur, fmtLocaleNum } from '../../screens/screenLocale';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

function localizeBinding(binding: OptimizedItem['binding'], locale: ActiveLocaleCode): string {
  switch (binding) {
    case 'none':
      return pickLocaleText(
        { tr: 'Serbest optimum', en: 'Unconstrained optimum', el: 'Ελεύθερο βέλτιστο', fr: 'Optimum libre' },
        locale
      );
    case 'satisfaction':
      return pickLocaleText(
        { tr: 'Memnuniyet tavanı', en: 'Satisfaction cap', el: 'Όριο ικανοποίησης', fr: 'Plafond satisfaction' },
        locale
      );
    case 'space':
      return pickLocaleText(
        { tr: 'Alan / kapasite sınırı', en: 'Space / capacity cap', el: 'Όριο χώρου / χωρητικότητας', fr: 'Limite d’espace / capacité' },
        locale
      );
    case 'lower_bound':
      return pickLocaleText(
        { tr: 'Alt indirim sınırı', en: 'Lower discount bound', el: 'Κατώτατο όριο έκπτωσης', fr: 'Plancher de remise' },
        locale
      );
  }
}

function localizeOnboardItemName(id: OnboardItemId, fallbackTr: string, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return fallbackTr;
  switch (id) {
    case 'duty_free':
      return pickLocaleText(
        { tr: fallbackTr, en: 'Duty-free retail', el: 'Αφορολόγητα (Duty-free)', fr: 'Boutique hors taxes (Duty-free)' },
        locale
      );
    case 'cafe':
      return pickLocaleText(
        { tr: fallbackTr, en: 'Café / buffet', el: 'Καφέ / κυλικείο', fr: 'Café / buffet' },
        locale
      );
    case 'vip_lounge':
      return pickLocaleText(
        { tr: fallbackTr, en: 'VIP lounge', el: 'VIP σαλόνι', fr: 'Salon VIP' },
        locale
      );
    case 'fast_track':
      return pickLocaleText(
        { tr: fallbackTr, en: 'Fast-track boarding', el: 'Ταχεία επιβίβαση (Fast-track)', fr: 'Accès rapide (Fast-track)' },
        locale
      );
  }
}

function localizeSegmentName(id: string, fallbackTr: string, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return fallbackTr;
  const map: Record<string, { tr: string; en: string; el: string; fr: string }> = {
    local_daily: { tr: fallbackTr, en: 'Local commuter', el: 'Τοπικοί μετακινούμενοι', fr: 'Voyageurs locaux' },
    foreign_tourist: { tr: fallbackTr, en: 'International tourist', el: 'Ξένοι τουρίστες', fr: 'Touristes internationaux' },
    visa_daytripper: { tr: fallbackTr, en: 'Visa-on-arrival day-tripper', el: 'Ημερήσιοι εκδρομείς βίζας πύλης', fr: 'Excursionnistes visa à l’arrivée' },
    diaspora: { tr: fallbackTr, en: 'Diaspora & VFR', el: 'Ομογένεια & επισκέπτες', fr: 'Diaspora et visites familiales' },
    tour_group: { tr: fallbackTr, en: 'Tour operator group', el: 'Οργανωμένα γκρουπ', fr: 'Groupes voyagistes' },
    corporate_official: { tr: fallbackTr, en: 'Corporate & official', el: 'Εταιρικοί & επίσημοι', fr: 'Affaires et officiels' },
    student_senior: { tr: fallbackTr, en: 'Student & senior', el: 'Φοιτητές & ηλικιωμένοι', fr: 'Étudiants et seniors' },
  };
  return map[id] ? pickLocaleText(map[id], locale) : fallbackTr;
}

export const OnboardRevPax: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const [assumptions, setAssumptions] = useState<OnboardAssumptions>(() => defaultOnboardAssumptions());
  const [maxPriceRisePct, setMaxPriceRisePct] = useState<number>(12);

  const passengers = ctx.commercial.totalAnnualPassengers;
  const assumptionLabel = pickLocaleText(
    {
      tr: ONBOARD_ASSUMPTION_LABEL_TR,
      en: 'Assumption — replace with your actuals',
      el: 'Παραδοχή — αντικαταστήστε με τα στοιχεία σας',
      fr: 'Hypothèse — remplacez par vos données réelles',
    },
    locale
  );
  const assumptionNote = pickLocaleText(
    {
      tr: ONBOARD_ASSUMPTION_NOTE_TR,
      en: 'Penetration, basket, gross margin, elasticity, and space caps are CAELUS assumptions, not measured sales records.',
      el: 'Η διείσδυση, το καλάθι, το περιθώριο, η ελαστικότητα και τα όρια χώρου είναι παραδοχές CAELUS και όχι μετρημένες πωλήσεις.',
      fr: 'Pénétration, panier, marge brute, élasticité et plafonds d’espace sont des hypothèses CAELUS, non des ventes mesurées.',
    },
    locale
  );
  const perPaxUnit = pickLocaleText(
    { tr: '€/yolcu', en: '€/pax', el: '€/επιβ.', fr: '€/pax' },
    locale
  );

  const prov = calcProv(ctx, assumptionLabel, REL_REFERENCE);

  const result = useMemo(
    () => computeOnboard({ passengers, assumptions }),
    [passengers, assumptions]
  );

  const say = SALES_FINDINGS[locale].onboard;
  useFinding({ title: say.each(`${fmtLocaleNum(result.revPaxEur, 2, locale)} €`), lead: say.year(fmtLocaleEur(result.netTotalEur, locale)) });

  const optimization = useMemo(
    () => optimizeOnboard({ assumptions, maxPriceRisePct, passengers }),
    [assumptions, maxPriceRisePct, passengers]
  );

  const segments = useMemo(() => {
    const segRes = computeSegments({
      totalAnnualPassengers: passengers,
      avgFareEur: ctx.params.avgTicketFareEur,
      weights: defaultSegmentWeights(),
    });
    return onboardBySegment(result.revPaxEur, segRes.rows);
  }, [passengers, ctx.params.avgTicketFareEur, result.revPaxEur]);

  const updateItem = (
    id: OnboardItemId,
    field: 'penetrationPct' | 'basketEur' | 'grossMarginPct',
    value: number
  ) => {
    setAssumptions((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: Number.isFinite(value) ? value : 0 },
    }));
  };

  const revPaxEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Yolcu başı net yan gelir (RevPAX)',
        en: 'Net onboard ancillary revenue per passenger (RevPAX)',
        el: 'Καθαρά παρεπόμενα έσοδα ανά επιβάτη (RevPAX)',
        fr: 'Revenu auxiliaire net par passager (RevPAX)',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'RevPAX = Σ (Penetrasyon × Sepet × Brüt marj)',
        en: 'RevPAX = Σ (Penetration × Basket × Gross margin)',
        el: 'RevPAX = Σ (Διείσδυση × Καλάθι × Μικτό περιθώριο)',
        fr: 'RevPAX = Σ (Pénétration × Panier × Marge brute)',
      },
      locale
    ),
    inputs: result.rows.map((r) => ({
      labelTr: localizeOnboardItemName(r.id, r.nameTr, locale),
      value: `${fmtPct(r.penetrationPct, 0)} × ${fmtNum(r.basketEur, 1)} € × ${fmtPct(r.grossMarginPct, 0)} = ${fmtNum(r.netPerPaxEur, 2)} €`,
    })),
    resultLabelTr: pickLocaleText(
      { tr: 'Toplam RevPAX', en: 'Total RevPAX', el: 'Συνολικό RevPAX', fr: 'RevPAX total' },
      locale
    ),
    resultValue: `${fmtNum(result.revPaxEur, 2)} ${perPaxUnit}`,
    basisTr: assumptionNote,
  };

  const rowEvidence = (r: OnboardItemRow): CalcEvidence => {
    const itemName = localizeOnboardItemName(r.id, r.nameTr, locale);
    return {
      titleTr: `${itemName} — ${pickLocaleText(
        { tr: 'net yan gelir', en: 'net ancillary revenue', el: 'καθαρά παρεπόμενα έσοδα', fr: 'revenu auxiliaire net' },
        locale
      )}`,
      formulaTr: pickLocaleText(
        {
          tr: 'Net = Yolcu × Penetrasyon × Sepet × Brüt marj',
          en: 'Net = Passengers × Penetration × Basket × Gross margin',
          el: 'Καθαρά = Επιβάτες × Διείσδυση × Καλάθι × Μικτό περιθώριο',
          fr: 'Net = Passagers × Pénétration × Panier × Marge brute',
        },
        locale
      ),
      inputs: [
        {
          labelTr: pickLocaleText({ tr: 'Yıllık yolcu', en: 'Annual passengers', el: 'Ετήσιοι επιβάτες', fr: 'Passagers annuels' }, locale),
          value: fmtInt(passengers),
        },
        {
          labelTr: pickLocaleText({ tr: 'Penetrasyon', en: 'Penetration', el: 'Διείσδυση', fr: 'Pénétration' }, locale),
          value: fmtPct(r.penetrationPct, 1),
        },
        {
          labelTr: pickLocaleText({ tr: 'Ortalama sepet', en: 'Average basket', el: 'Μέσο καλάθι', fr: 'Panier moyen' }, locale),
          value: `${fmtNum(r.basketEur, 2)} €`,
        },
        {
          labelTr: pickLocaleText({ tr: 'Brüt marj', en: 'Gross margin', el: 'Μικτό περιθώριο', fr: 'Marge brute' }, locale),
          value: fmtPct(r.grossMarginPct, 1),
        },
      ],
      steps: [
        {
          labelTr: pickLocaleText({ tr: 'Alıcı yolcu', en: 'Buying passengers', el: 'Αγοραστές επιβάτες', fr: 'Passagers acheteurs' }, locale),
          expression: pickLocaleText(
            { tr: 'Yolcu × Penetrasyon', en: 'Passengers × Penetration', el: 'Επιβάτες × Διείσδυση', fr: 'Passagers × Pénétration' },
            locale
          ),
          value: fmtInt(r.buyers),
        },
        {
          labelTr: pickLocaleText({ tr: 'Yolcu başı net', en: 'Net per pax', el: 'Καθαρά ανά επιβάτη', fr: 'Net par pax' }, locale),
          expression: pickLocaleText(
            { tr: 'Pen × Sepet × Marj', en: 'Pen × Basket × Margin', el: 'Διείσδ. × Καλάθι × Περιθ.', fr: 'Pén. × Panier × Marge' },
            locale
          ),
          value: `${fmtNum(r.netPerPaxEur, 2)} €`,
        },
      ],
      resultLabelTr: pickLocaleText(
        { tr: 'Yıllık net yan gelir', en: 'Annual net ancillary', el: 'Ετήσια καθαρά παρεπόμενα', fr: 'Auxiliaire net annuel' },
        locale
      ),
      resultValue: fmtEur(r.netTotalEur),
      basisTr: assumptionNote,
    };
  };

  const optEvidence = (o: OptimizedItem): CalcEvidence => {
    const itemName = localizeOnboardItemName(o.id, o.nameTr, locale);
    return {
      titleTr: `${itemName} — ${pickLocaleText(
        { tr: 'fiyat optimizasyonu', en: 'price optimization', el: 'βελτιστοποίηση τιμής', fr: 'optimisation tarifaire' },
        locale
      )}`,
      formulaTr: pickLocaleText(
        {
          tr: "Pen' = min(Pen × (1 + x)^(−ε), Alan sınırı); Net' = Pen' × (Sepet × (1 + x) − Birim maliyet)",
          en: "Pen' = min(Pen × (1 + x)^(−ε), Space cap); Net' = Pen' × (Basket × (1 + x) − Unit cost)",
          el: "Pen' = min(Pen × (1 + x)^(−ε), Όριο χώρου)· Net' = Pen' × (Καλάθι × (1 + x) − Κόστος μονάδας)",
          fr: "Pen' = min(Pen × (1 + x)^(−ε), Plafond espace) ; Net' = Pen' × (Panier × (1 + x) − Coût unitaire)",
        },
        locale
      ),
      inputs: [
        {
          labelTr: pickLocaleText({ tr: 'Esneklik (ε)', en: 'Elasticity (ε)', el: 'Ελαστικότητα (ε)', fr: 'Élasticité (ε)' }, locale),
          value: fmtNum(o.elasticity, 2),
        },
        {
          labelTr: pickLocaleText({ tr: 'Alan penetrasyon tavanı', en: 'Space penetration cap', el: 'Όριο διείσδυσης χώρου', fr: 'Plafond de pénétration' }, locale),
          value: fmtPct(o.maxPenetrationPct, 0),
        },
        {
          labelTr: pickLocaleText({ tr: 'Birim maliyet', en: 'Unit cost', el: 'Κόστος μονάδας', fr: 'Coût unitaire' }, locale),
          value: `${fmtNum(o.unitCostEur, 2)} €`,
        },
        {
          labelTr: pickLocaleText({ tr: 'Memnuniyet artış tavanı', en: 'Satisfaction price-rise cap', el: 'Όριο αύξησης ικανοποίησης', fr: 'Plafond hausse satisfaction' }, locale),
          value: fmtPct(maxPriceRisePct, 0),
        },
        {
          labelTr: pickLocaleText({ tr: 'Önerilen fiyat değişimi (x)', en: 'Recommended price change (x)', el: 'Προτεινόμενη μεταβολή τιμής (x)', fr: 'Variation tarifaire recommandée (x)' }, locale),
          value: `${o.priceChangePct >= 0 ? '+' : ''}${o.priceChangePct}%`,
        },
      ],
      resultLabelTr: pickLocaleText(
        { tr: 'Önerilen yolcu başı net', en: 'Recommended net per pax', el: 'Προτεινόμενο καθαρό ανά επιβάτη', fr: 'Net recommandé par pax' },
        locale
      ),
      resultValue: `${fmtNum(o.newNetPerPaxEur, 2)} € (${o.upliftPerPaxEur >= 0 ? '+' : ''}${fmtNum(o.upliftPerPaxEur, 2)} €)`,
      basisTr: `${pickLocaleText(
        { tr: 'Belirleyici kısıt', en: 'Binding constraint', el: 'Δεσμευτικός περιορισμός', fr: 'Contrainte active' },
        locale
      )}: ${localizeBinding(o.binding, locale)}.`,
    };
  };

  return (
    <ScreenRoot testId="screen-onboard">
      <Section
        title={t('ui.onboardRevPaxTitle')}
        subtitle={pickLocaleText(
          {
            tr: `${fmtInt(passengers)} yıllık yolcu · 6 kanallı model varsayımı ${fmtNum(EXISTING_MODEL_ANCILLARY_PER_PAX_EUR, 2)} €/yolcu`,
            en: `${fmtInt(passengers)} annual passengers · 6-channel model baseline ${fmtNum(EXISTING_MODEL_ANCILLARY_PER_PAX_EUR, 2)} €/pax`,
            el: `${fmtInt(passengers)} ετήσιοι επιβάτες · βάση μοντέλου 6 καναλιών ${fmtNum(EXISTING_MODEL_ANCILLARY_PER_PAX_EUR, 2)} €/επιβ.`,
            fr: `${fmtInt(passengers)} passagers annuels · base modèle 6 canaux ${fmtNum(EXISTING_MODEL_ANCILLARY_PER_PAX_EUR, 2)} €/pax`,
          },
          locale
        )}
        right={<Pill tone="warn">{t('ui.assumptionTag')}</Pill>}
      >
        <Note>{assumptionNote}</Note>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText(
                  { tr: 'Yolcu başı net (RevPAX)', en: 'Net per pax (RevPAX)', el: 'Καθαρά ανά επιβ. (RevPAX)', fr: 'Net par pax (RevPAX)' },
                  locale
                ),
                value: `${fmtNum(result.revPaxEur, 2)} €`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Yıllık net yan gelir', en: 'Annual net ancillary', el: 'Ετήσια καθαρά παρεπόμενα', fr: 'Auxiliaire net annuel' },
                  locale
                ),
                value: fmtEur(result.netTotalEur),
              },
              {
                labelTr: pickLocaleText(
                  { tr: '6 kanal modeline göre fark', en: 'Delta vs. 6-channel model', el: 'Διαφορά από μοντέλο 6 καναλιών', fr: 'Écart vs modèle 6 canaux' },
                  locale
                ),
                value: fmtSignedEur(result.deltaVsExistingEur),
                sub: `${pickLocaleText({ tr: 'Baz', en: 'Base', el: 'Βάση', fr: 'Base' }, locale)}: ${fmtNum(EXISTING_MODEL_ANCILLARY_PER_PAX_EUR, 2)} ${perPaxUnit}`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Optimum ek kazanç', en: 'Optimal uplift gain', el: 'Βέλτιστο επιπλέον κέρδος', fr: 'Gain d’optimisation' },
                  locale
                ),
                value: fmtSignedEur(optimization.upliftTotalEur),
                sub: `${fmtNum(optimization.optimizedRevPaxEur, 2)} ${perPaxUnit}`,
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={revPaxEvidence} />
        </div>
      </Section>

      <Section
        title={t('ui.itemAssumptionsTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Her kalem için penetrasyon, sepet ve brüt marjı düzenleyin',
            en: 'Adjust penetration, basket size, and gross margin for each item',
            el: 'Ρυθμίστε διείσδυση, καλάθι και μικτό περιθώριο ανά κατηγορία',
            fr: 'Ajustez pénétration, panier moyen et marge brute pour chaque poste',
          },
          locale
        )}
      >
        <div className="cx-stack-sm">
          {ONBOARD_ITEMS.map((spec) => {
            const cur = assumptions[spec.id];
            return (
              <div
                key={spec.id}
                style={{
                  border: '1px solid var(--cx-line)',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}
                className="cx-stack-sm"
              >
                <div className="cx-between">
                  <strong style={{ fontSize: 12 }}>{localizeOnboardItemName(spec.id, spec.nameTr, locale)}</strong>
                  <span className="cx-note">
                    {t('ui.spaceCapLabel')} {fmtPct(spec.maxPenetrationPct, 0)} {t('ui.elasticityPrefix')}{fmtNum(spec.elasticity, 1)}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  <NumberField
                    label={pickLocaleText({ tr: 'Penetrasyon (%)', en: 'Penetration (%)', el: 'Διείσδυση (%)', fr: 'Pénétration (%)' }, locale)}
                    value={cur.penetrationPct}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(v) => updateItem(spec.id, 'penetrationPct', v)}
                  />
                  <NumberField
                    label={pickLocaleText({ tr: 'Sepet (€)', en: 'Basket (€)', el: 'Καλάθι (€)', fr: 'Panier (€)' }, locale)}
                    value={cur.basketEur}
                    min={0}
                    max={250}
                    step={1}
                    onChange={(v) => updateItem(spec.id, 'basketEur', v)}
                  />
                  <NumberField
                    label={pickLocaleText({ tr: 'Brüt marj (%)', en: 'Gross margin (%)', el: 'Μικτό περιθ. (%)', fr: 'Marge brute (%)' }, locale)}
                    value={cur.grossMarginPct}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(v) => updateItem(spec.id, 'grossMarginPct', v)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        title={t('ui.itemRevenuesTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Yolcu başına net katkı ve yıllık toplam',
            en: 'Net contribution per passenger and annual total',
            el: 'Καθαρή συνεισφορά ανά επιβάτη και ετήσιο σύνολο',
            fr: 'Contribution nette par passager et total annuel',
          },
          locale
        )}
      >
        <DataTable<OnboardItemRow>
          testId="onboard-items-table"
          columns={[
            {
              key: 'name',
              headerTr: pickLocaleText({ tr: 'Kalem', en: 'Item', el: 'Κατηγορία', fr: 'Poste' }, locale),
              widthPct: 40,
              render: (r) => localizeOnboardItemName(r.id, r.nameTr, locale),
            },
            { key: 'rev', headerTr: 'RevPAX', numeric: true, widthPct: 20, render: (r) => `${fmtNum(r.netPerPaxEur, 2)} €` },
            {
              key: 'net',
              headerTr: pickLocaleText({ tr: 'Yıllık net', en: 'Annual net', el: 'Ετήσιο καθαρό', fr: 'Net annuel' }, locale),
              numeric: true,
              widthPct: 24,
              render: (r) => fmtEur(r.netTotalEur),
            },
            {
              key: 'sh',
              headerTr: pickLocaleText({ tr: 'Pay', en: 'Share', el: 'Μερίδιο', fr: 'Part' }, locale),
              numeric: true,
              widthPct: 16,
              render: (r) => fmtPct(r.sharePct, 0),
            },
          ]}
          rows={result.rows}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={rowEvidence}
        />
      </Section>

      <Section
        title={t('ui.marginMaxSuggestTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Müşteri memnuniyeti (azami fiyat artışı) ve alan kapasitesi kısıtı altında',
            en: 'Subject to customer satisfaction (max price rise) and space capacity limits',
            el: 'Υπό περιορισμούς ικανοποίησης πελατών (μέγιστη αύξηση τιμής) και χωρητικότητας',
            fr: 'Sous contraintes de satisfaction client (hausse max) et de capacité d’espace',
          },
          locale
        )}
      >
        <SliderField
          label={pickLocaleText(
            {
              tr: 'Memnuniyet kısıtı — azami fiyat artışı',
              en: 'Satisfaction cap — max price increase',
              el: 'Όριο ικανοποίησης — μέγιστη αύξηση τιμής',
              fr: 'Contrainte satisfaction — hausse tarifaire max',
            },
            locale
          )}
          value={maxPriceRisePct}
          min={0}
          max={30}
          step={1}
          unit="%"
          onChange={setMaxPriceRisePct}
        />
        <DataTable<OptimizedItem>
          testId="onboard-opt-table"
          columns={[
            {
              key: 'name',
              headerTr: pickLocaleText({ tr: 'Kalem', en: 'Item', el: 'Κατηγορία', fr: 'Poste' }, locale),
              widthPct: 36,
              render: (o) => localizeOnboardItemName(o.id, o.nameTr, locale),
            },
            {
              key: 'chg',
              headerTr: pickLocaleText({ tr: 'Fiyat', en: 'Price', el: 'Τιμή', fr: 'Prix' }, locale),
              numeric: true,
              widthPct: 16,
              render: (o) => `${o.priceChangePct >= 0 ? '+' : ''}${o.priceChangePct}%`,
            },
            {
              key: 'newNet',
              headerTr: pickLocaleText({ tr: 'Yeni RevPAX', en: 'New RevPAX', el: 'Νέο RevPAX', fr: 'Nouveau RevPAX' }, locale),
              numeric: true,
              widthPct: 22,
              render: (o) => `${fmtNum(o.newNetPerPaxEur, 2)} €`,
            },
            {
              key: 'bind',
              headerTr: pickLocaleText({ tr: 'Kısıt', en: 'Constraint', el: 'Περιορισμός', fr: 'Contrainte' }, locale),
              widthPct: 26,
              render: (o) => (
                <Pill tone={o.upliftPerPaxEur > 0.01 ? 'ok' : 'neutral'}>{localizeBinding(o.binding, locale)}</Pill>
              ),
            },
          ]}
          rows={optimization.items}
          rowKey={(o) => o.id}
          rowProvenance={() => prov}
          rowEvidence={optEvidence}
        />
      </Section>

      <Section
        title={t('ui.segmentRevBreakdownTitle')}
        subtitle={pickLocaleText(
          {
            tr: "Harcama katsayıları ortalama RevPAX'ı koruyacak biçimde normalize edilir",
            en: 'Spend factors are normalized to preserve overall average RevPAX',
            el: 'Οι συντελεστές δαπάνης κανονικοποιούνται ώστε να διατηρείται το μέσο RevPAX',
            fr: 'Les coefficients de dépense sont normalisés pour conserver le RevPAX moyen',
          },
          locale
        )}
      >
        <DataTable<OnboardSegmentRow>
          testId="onboard-segments-table"
          columns={[
            {
              key: 'seg',
              headerTr: pickLocaleText({ tr: 'Segment', en: 'Segment', el: 'Τμήμα', fr: 'Segment' }, locale),
              widthPct: 40,
              render: (s) => localizeSegmentName(s.id, s.nameTr, locale),
            },
            {
              key: 'fac',
              headerTr: pickLocaleText({ tr: 'Katsayı', en: 'Factor', el: 'Συντ.', fr: 'Coeff.' }, locale),
              numeric: true,
              widthPct: 16,
              render: (s) => `${fmtNum(s.spendFactor, 2)}×`,
            },
            { key: 'rp', headerTr: 'RevPAX', numeric: true, widthPct: 20, render: (s) => `${fmtNum(s.revPaxEur, 2)} €` },
            {
              key: 'tot',
              headerTr: pickLocaleText({ tr: 'Yıllık net', en: 'Annual net', el: 'Ετήσιο καθαρό', fr: 'Net annuel' }, locale),
              numeric: true,
              widthPct: 24,
              render: (s) => fmtEur(s.netTotalEur),
            },
          ]}
          rows={segments}
          rowKey={(s) => s.id}
          rowProvenance={() => prov}
          rowEvidence={(s) => {
            const segName = localizeSegmentName(s.id, s.nameTr, locale);
            return {
              titleTr: `${segName} — ${pickLocaleText(
                { tr: 'segment yan geliri', en: 'segment ancillary revenue', el: 'παρεπόμενα έσοδα τμήματος', fr: 'revenu auxiliaire du segment' },
                locale
              )}`,
              formulaTr: pickLocaleText(
                {
                  tr: 'Segment RevPAX = Ortalama RevPAX × Normalize katsayı',
                  en: 'Segment RevPAX = Average RevPAX × Normalized spend factor',
                  el: 'RevPAX Τμήματος = Μέσο RevPAX × Κανονικοποιημένος συντελεστής',
                  fr: 'RevPAX segment = RevPAX moyen × Coefficient normalisé',
                },
                locale
              ),
              inputs: [
                {
                  labelTr: pickLocaleText({ tr: 'Yıllık yolcu', en: 'Annual passengers', el: 'Ετήσιοι επιβάτες', fr: 'Passagers annuels' }, locale),
                  value: fmtInt(s.passengers),
                },
                {
                  labelTr: pickLocaleText({ tr: 'Normalize katsayı', en: 'Normalized factor', el: 'Κανονικοποιημένος συντελεστής', fr: 'Coefficient normalisé' }, locale),
                  value: `${fmtNum(s.spendFactor, 2)}×`,
                },
              ],
              resultLabelTr: pickLocaleText(
                { tr: 'Segment net yan geliri', en: 'Segment net ancillary', el: 'Καθαρά παρεπόμενα τμήματος', fr: 'Revenu auxiliaire net du segment' },
                locale
              ),
              resultValue: fmtEur(s.netTotalEur),
            };
          }}
        />
        <Note>
          {t('ui.totalAncillaryContrib')}{' '}
          <ProofTooltip evidence={revPaxEvidence}>{fmtEur(result.netTotalEur)}</ProofTooltip>
        </Note>
      </Section>
    </ScreenRoot>
  );
};
