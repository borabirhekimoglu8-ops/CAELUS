/**
 * CAELUS OS — Task 27: Personal Decision Memory & Forecast Scorecard (`DecisionAccuracyCard.tsx`)
 *
 * Compares prior pricing, route, or campaign decision forecasts against realized outcomes,
 * reporting personal hit rate (±15%) and optimism/conservatism calibration bias.
 */

import React, { useMemo, useState } from 'react';
import { Award, PlusCircle, Target, TrendingDown, TrendingUp } from 'lucide-react';
import {
  getActiveIntlLocale,
  getActiveLocale,
  pickLocaleText,
  useI18n,
} from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export type DecisionRecordCategory =
  | 'Pricing / Tariff'
  | 'New Route / Frequency'
  | 'Campaign / Agency'
  | 'Fiyat / Tarife'
  | 'Yeni Hat / Frekans'
  | 'Kampanya / Acente'
  | (string & {});

export interface PersonalDecisionOutcome {
  id: string;
  dateIso: string;
  category: DecisionRecordCategory;
  titleTr: string;
  corridorCode: string;
  predictedNetImpactEur: number;
  actualNetImpactEur: number;
  predictedLoadPct: number;
  actualLoadPct: number;
}

export interface DecisionAccuracyMetrics {
  totalDecisions: number;
  hitCount: number;
  hitRatePct: number;
  meanAbsoluteErrorPct: number;
  meanSignedBiasEur: number;
  biasClassificationTr: string;
  coachingAdviceTr: string;
}

const BUILTIN_DECISION_LOCALIZED: Record<
  string,
  {
    category: { tr: string; en: string; el: string; fr: string };
    title: { tr: string; en: string; el: string; fr: string };
  }
> = {
  'dec-2026-01': {
    category: {
      tr: 'Fiyat / Tarife',
      en: 'Pricing / Tariff',
      el: 'Τιμολόγηση / Ναύλος',
      fr: 'Tarification',
    },
    title: {
      tr: 'Hafta sonu tek yön tarifede +3 € dinamik artış',
      en: 'Weekend one-way tariff +3 € dynamic uplift',
      el: 'Δυναμική αύξηση +3 € στον ναύλο μονής διαδρομής Σαββατοκύριακου',
      fr: 'Hausse dynamique +3 € sur le tarif aller simple week-end',
    },
  },
  'dec-2026-02': {
    category: {
      tr: 'Kampanya / Acente',
      en: 'Campaign / Agency',
      el: 'Καμπάνια / Πρακτορείο',
      fr: 'Campagne / Agence',
    },
    title: {
      tr: 'Otel acentelerine Salı-Çarşamba %12 erken kontenjan',
      en: 'Tue–Wed 12% early allotment for hotel agencies',
      el: 'Πρόωρη διάθεση 12% Τρίτης-Τετάρτης για ξενοδοχειακά πρακτορεία',
      fr: 'Allotement anticipé 12% mar–mer pour agences hôtelières',
    },
  },
  'dec-2026-03': {
    category: {
      tr: 'Yeni Hat / Frekans',
      en: 'New Route / Frequency',
      el: 'Νέα Γραμμή / Συχνότητα',
      fr: 'Nouvelle ligne / Fréquence',
    },
    title: {
      tr: 'Cuma akşam 18:00 ek sefer açılışı',
      en: 'Friday 18:00 additional evening sailing launch',
      el: 'Προσθήκη απογευματινού δρομολογίου Παρασκευής 18:00',
      fr: 'Lancement d’une traversée supplémentaire vendredi 18:00',
    },
  },
  'dec-2026-04': {
    category: {
      tr: 'Fiyat / Tarife',
      en: 'Pricing / Tariff',
      el: 'Τιμολόγηση / Ναύλος',
      fr: 'Tarification',
    },
    title: {
      tr: 'VIP salon & öncelikli biniş +14 € paketi',
      en: 'VIP lounge & priority boarding +14 € bundle',
      el: 'Πακέτο VIP σαλόνι & προτεραιότητα επιβίβασης +14 €',
      fr: 'Forfait salon VIP & embarquement prioritaire +14 €',
    },
  },
};

export function getInitialDecisionOutcomes(locale?: ActiveLocaleCode): PersonalDecisionOutcome[] {
  const loc = locale ?? getActiveLocale();
  return [
    {
      id: 'dec-2026-01',
      dateIso: '2026-04-18',
      category: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-01'].category, loc),
      titleTr: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-01'].title, loc),
      corridorCode: 'TRSEF-GRSMI',
      predictedNetImpactEur: 48000,
      actualNetImpactEur: 44200,
      predictedLoadPct: 71,
      actualLoadPct: 68,
    },
    {
      id: 'dec-2026-02',
      dateIso: '2026-05-04',
      category: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-02'].category, loc),
      titleTr: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-02'].title, loc),
      corridorCode: 'TRSEF-GRSMI',
      predictedNetImpactEur: 32000,
      actualNetImpactEur: 35600,
      predictedLoadPct: 62,
      actualLoadPct: 66,
    },
    {
      id: 'dec-2026-03',
      dateIso: '2026-05-22',
      category: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-03'].category, loc),
      titleTr: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-03'].title, loc),
      corridorCode: 'TRKUS-GRSMI',
      predictedNetImpactEur: 64000,
      actualNetImpactEur: 51500,
      predictedLoadPct: 74,
      actualLoadPct: 63,
    },
    {
      id: 'dec-2026-04',
      dateIso: '2026-06-02',
      category: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-04'].category, loc),
      titleTr: pickLocaleText(BUILTIN_DECISION_LOCALIZED['dec-2026-04'].title, loc),
      corridorCode: 'TRSEF-GRSMI',
      predictedNetImpactEur: 27000,
      actualNetImpactEur: 28900,
      predictedLoadPct: 68,
      actualLoadPct: 69,
    },
  ];
}

export const INITIAL_DECISION_OUTCOMES: readonly PersonalDecisionOutcome[] =
  getInitialDecisionOutcomes('en');

function localizeCategory(category: DecisionRecordCategory, locale: ActiveLocaleCode): string {
  if (category === 'Fiyat / Tarife' || category === 'Pricing / Tariff') {
    return pickLocaleText(
      { tr: 'Fiyat / Tarife', en: 'Pricing / Tariff', el: 'Τιμολόγηση / Ναύλος', fr: 'Tarification' },
      locale
    );
  }
  if (category === 'Yeni Hat / Frekans' || category === 'New Route / Frequency') {
    return pickLocaleText(
      {
        tr: 'Yeni Hat / Frekans',
        en: 'New Route / Frequency',
        el: 'Νέα Γραμμή / Συχνότητα',
        fr: 'Nouvelle ligne / Fréquence',
      },
      locale
    );
  }
  if (category === 'Kampanya / Acente' || category === 'Campaign / Agency') {
    return pickLocaleText(
      { tr: 'Kampanya / Acente', en: 'Campaign / Agency', el: 'Καμπάνια / Πρακτορείο', fr: 'Campagne / Agence' },
      locale
    );
  }
  return category;
}

export function evaluateDecisionAccuracy(
  records: readonly PersonalDecisionOutcome[],
  locale?: ActiveLocaleCode
): DecisionAccuracyMetrics {
  const loc = locale ?? getActiveLocale();
  const intlLoc = getActiveIntlLocale(loc);

  if (records.length === 0) {
    return {
      totalDecisions: 0,
      hitCount: 0,
      hitRatePct: 0,
      meanAbsoluteErrorPct: 0,
      meanSignedBiasEur: 0,
      biasClassificationTr: pickLocaleText(
        {
          tr: 'Dengeli Kalibrasyon',
          en: 'Balanced Calibration',
          el: 'Ισορροπημένη Βαθμονόμηση',
          fr: 'Calibration équilibrée',
        },
        loc
      ),
      coachingAdviceTr: pickLocaleText(
        {
          tr: 'Henüz değerlendirilen karar yok; ilk karar sonucunu kaydedin.',
          en: 'No evaluated decisions yet; log your first decision outcome.',
          el: 'Δεν υπάρχουν αξιολογημένες αποφάσεις ακόμη· καταχωρίστε το πρώτο αποτέλεσμα.',
          fr: 'Aucune décision évaluée pour l’instant ; enregistrez un premier résultat.',
        },
        loc
      ),
    };
  }

  let hitCount = 0;
  let sumAbsErrPct = 0;
  let sumBiasEur = 0;

  for (const r of records) {
    const denom = Math.max(1000, Math.abs(r.predictedNetImpactEur));
    const errPct = (Math.abs(r.actualNetImpactEur - r.predictedNetImpactEur) / denom) * 100;
    sumAbsErrPct += errPct;
    const delta = r.actualNetImpactEur - r.predictedNetImpactEur;
    sumBiasEur += delta;
    if (errPct <= 15) hitCount++;
  }

  const hitRatePct = Number(((hitCount / records.length) * 100).toFixed(1));
  const meanAbsoluteErrorPct = Number((sumAbsErrPct / records.length).toFixed(1));
  const meanSignedBiasEur = Math.round(sumBiasEur / records.length);

  let biasClassificationTr = pickLocaleText(
    {
      tr: 'Dengeli Kalibrasyon',
      en: 'Balanced Calibration',
      el: 'Ισορροπημένη Βαθμονόμηση',
      fr: 'Calibration équilibrée',
    },
    loc
  );
  let coachingAdviceTr = pickLocaleText(
    {
      tr: 'Tahminleriniz gerçekleşen sonuçlarla ±%15 bandında dengeli seyrediyor; mevcut varsayım seti güvenilir.',
      en: 'Your forecasts track realized outcomes within the ±15% band; your current assumption set is well-calibrated.',
      el: 'Οι προβλέψεις σας παραμένουν εντός ±15% των πραγματικών αποτελεσμάτων· το σύνολο παραδοχών είναι αξιόπιστο.',
      fr: 'Vos prévisions restent dans la bande ±15% par rapport au réalisé ; vos hypothèses sont bien calibrées.',
    },
    loc
  );

  if (meanSignedBiasEur <= -2500) {
    const absFmt = Math.abs(meanSignedBiasEur).toLocaleString(intlLoc);
    biasClassificationTr = pickLocaleText(
      {
        tr: 'İyimser Sapma',
        en: 'Optimistic Bias',
        el: 'Αισιόδοξη Απόκλιση',
        fr: 'Biais optimiste',
      },
      loc
    );
    coachingAdviceTr = pickLocaleText(
      {
        tr: `Ortalama tahmininiz gerçekleşenin ${absFmt} € üzerinde kalıyor. Yeni hat/frekans kararlarında doluluk varsayımını 4–6 puan daha temkinli alın.`,
        en: `Your average forecast exceeds realized impact by ${absFmt} €. Trim load factor assumptions by 4–6 pts on new route/frequency decisions.`,
        el: `Η μέση πρόβλεψή σας υπερβαίνει το πραγματικό αποτέλεσμα κατά ${absFmt} €. Μειώστε τις παραδοχές πληρότητας κατά 4–6 μονάδες σε νέες γραμμές.`,
        fr: `Votre prévision moyenne dépasse le réalisé de ${absFmt} €. Abaissez vos hypothèses de remplissage de 4 à 6 points sur les nouvelles lignes.`,
      },
      loc
    );
  } else if (meanSignedBiasEur >= 2500) {
    const biasFmt = meanSignedBiasEur.toLocaleString(intlLoc);
    biasClassificationTr = pickLocaleText(
      {
        tr: 'Temkinli (Kötümser) Sapma',
        en: 'Conservative Bias',
        el: 'Συντηρητική Απόκλιση',
        fr: 'Biais prudent',
      },
      loc
    );
    coachingAdviceTr = pickLocaleText(
      {
        tr: `Gerçekleşen kâr tahmininizin ortalama +${biasFmt} € üzerinde; kârlı kampanya fırsatlarında daha cesur kapasite açabilirsiniz.`,
        en: `Realized profit beats your forecast by an average of +${biasFmt} €; you can allocate more capacity to high-yield campaign windows.`,
        el: `Το πραγματικό κέρδος υπερβαίνει την πρόβλεψη κατά μέσο όρο +${biasFmt} €· μπορείτε να διαθέσετε περισσότερη χωρητικότητα σε κερδοφόρες καμπάνιες.`,
        fr: `Le profit réalisé dépasse vos prévisions de +${biasFmt} € en moyenne ; vous pouvez engager plus de capacité sur les campagnes rentables.`,
      },
      loc
    );
  }

  return {
    totalDecisions: records.length,
    hitCount,
    hitRatePct,
    meanAbsoluteErrorPct,
    meanSignedBiasEur,
    biasClassificationTr,
    coachingAdviceTr,
  };
}

interface DecisionAccuracyCardProps {
  initialRecords?: readonly PersonalDecisionOutcome[];
}

export const DecisionAccuracyCard: React.FC<DecisionAccuracyCardProps> = ({
  initialRecords = INITIAL_DECISION_OUTCOMES,
}) => {
  const { t, locale, intlLocale } = useI18n();
  const [records, setRecords] = useState<PersonalDecisionOutcome[]>([...initialRecords]);
  const [titleInput, setTitleInput] = useState('');
  const [predInput, setPredInput] = useState('40000');
  const [actInput, setActInput] = useState('37500');

  const localizedRecords = useMemo(
    () =>
      records.map((r) => {
        const builtin = BUILTIN_DECISION_LOCALIZED[r.id];
        if (!builtin) {
          return { ...r, category: localizeCategory(r.category, locale) };
        }
        return {
          ...r,
          titleTr: pickLocaleText(builtin.title, locale),
          category: pickLocaleText(builtin.category, locale),
        };
      }),
    [records, locale]
  );

  const metrics = useMemo(
    () => evaluateDecisionAccuracy(localizedRecords, locale),
    [localizedRecords, locale]
  );

  const fmtPctDisplay = (v: number) => (locale === 'tr' ? `%${v}` : `${v}%`);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) return;
    const next: PersonalDecisionOutcome = {
      id: `dec-${Date.now()}`,
      dateIso: new Date().toISOString().slice(0, 10),
      category: pickLocaleText(
        { tr: 'Fiyat / Tarife', en: 'Pricing / Tariff', el: 'Τιμολόγηση / Ναύλος', fr: 'Tarification' },
        locale
      ),
      titleTr: titleInput.trim(),
      corridorCode: 'TRSEF-GRSMI',
      predictedNetImpactEur: Number(predInput) || 0,
      actualNetImpactEur: Number(actInput) || 0,
      predictedLoadPct: 68,
      actualLoadPct: 66,
    };
    setRecords((prev) => [next, ...prev]);
    setTitleInput('');
  };

  return (
    <section
      data-testid="decision-accuracy-card"
      style={{
        background: 'rgba(15, 25, 45, 0.72)',
        backdropFilter: 'blur(12px)',
        color: '#F1F5F9',
        border: '1px solid rgba(148, 179, 214, 0.16)',
        borderRadius: '10px',
        padding: '16px',
        fontVariantNumeric: 'tabular-nums',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Award size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.decisionAccuracyTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.decisionAccuracySub')}
            </div>
          </div>
        </div>
        <span
          data-testid="decision-bias-badge"
          style={{
            padding: '4px 10px',
            borderRadius: '6px',
            background: 'rgba(56, 189, 248, 0.14)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            color: '#7DD3FC',
            fontSize: '11.5px',
            fontWeight: 700,
          }}
        >
          {metrics.biasClassificationTr}
        </span>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '11px', borderRadius: '8px', borderTop: '3px solid #38BDF8' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Target size={12} color="#38BDF8" /> {t('ui.personalHitRateTitle')}
          </div>
          <div data-testid="decision-hit-rate" style={{ fontSize: '20px', fontWeight: 700, color: '#F1F5F9', marginTop: '4px' }}>
            {fmtPctDisplay(metrics.hitRatePct)}
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>
            {metrics.hitCount} / {metrics.totalDecisions} {t('ui.decisionsAccurateSuffix')}
          </div>
        </div>

        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '11px', borderRadius: '8px', borderTop: '3px solid #6366F1' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.meanAbsErrorTitle')}</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#F1F5F9', marginTop: '4px' }}>
            {fmtPctDisplay(metrics.meanAbsoluteErrorPct)}
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{t('ui.allEvaluatedDecisions')}</div>
        </div>

        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '11px', borderRadius: '8px', borderTop: '3px solid #34D399' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: '4px' }}>
            {metrics.meanSignedBiasEur >= 0 ? <TrendingUp size={12} color="#34D399" /> : <TrendingDown size={12} color="#F87171" />}
            {t('ui.meanSignedBiasTitle')}
          </div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: metrics.meanSignedBiasEur >= 0 ? '#34D399' : '#FCA5A5', marginTop: '4px' }}>
            {metrics.meanSignedBiasEur >= 0 ? '+' : ''}
            {metrics.meanSignedBiasEur.toLocaleString(intlLocale)} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{t('ui.actualMinusForecast')}</div>
        </div>
      </div>

      <div style={{ background: 'rgba(11, 20, 38, 0.84)', borderLeft: '3px solid #38BDF8', padding: '10px 12px', borderRadius: '6px', fontSize: '12px', color: '#CBD5E1' }}>
        {metrics.coachingAdviceTr}
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid rgba(148, 179, 214, 0.20)', color: '#94A3B8', textAlign: 'left' }}>
            <th style={{ padding: '6px' }}>{t('ui.decisionCol')}</th>
            <th style={{ padding: '6px', textAlign: 'right' }}>{t('ui.forecastCol')}</th>
            <th style={{ padding: '6px', textAlign: 'right' }}>{t('ui.actualCol')}</th>
            <th style={{ padding: '6px', textAlign: 'right' }}>{t('ui.diffCol')}</th>
          </tr>
        </thead>
        <tbody>
          {localizedRecords.map((r) => {
            const diff = r.actualNetImpactEur - r.predictedNetImpactEur;
            return (
              <tr key={r.id} style={{ borderBottom: '1px solid rgba(148, 179, 214, 0.12)' }}>
                <td style={{ padding: '6px', color: '#F1F5F9' }}>
                  <div>{r.titleTr}</div>
                  <div style={{ fontSize: '10.5px', color: '#94A3B8' }}>{r.dateIso} • {r.category} • {r.corridorCode}</div>
                </td>
                <td style={{ padding: '6px', textAlign: 'right', color: '#CBD5E1' }}>
                  {r.predictedNetImpactEur.toLocaleString(intlLocale)} €
                </td>
                <td style={{ padding: '6px', textAlign: 'right', color: '#F1F5F9', fontWeight: 600 }}>
                  {r.actualNetImpactEur.toLocaleString(intlLocale)} €
                </td>
                <td style={{ padding: '6px', textAlign: 'right', color: diff >= 0 ? '#34D399' : '#FCA5A5', fontWeight: 700 }}>
                  {diff >= 0 ? '+' : ''}
                  {diff.toLocaleString(intlLocale)} €
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <form onSubmit={handleAdd} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: '8px' }}>
        <input
          type="text"
          data-testid="decision-title-input"
          value={titleInput}
          onChange={(e) => setTitleInput(e.target.value)}
          placeholder={t('ui.newDecisionPlaceholder')}
          style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '7px 9px', fontSize: '12px' }}
        />
        <input
          type="number"
          value={predInput}
          onChange={(e) => setPredInput(e.target.value)}
          aria-label={t('ui.forecastEurAria')}
          style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '7px 9px', fontSize: '12px' }}
        />
        <input
          type="number"
          value={actInput}
          onChange={(e) => setActInput(e.target.value)}
          aria-label={t('ui.actualEurAria')}
          style={{ background: 'rgba(7, 13, 25, 0.88)', color: '#F1F5F9', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '7px 9px', fontSize: '12px' }}
        />
        <button
          type="submit"
          data-testid="decision-add-btn"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            background: 'var(--caelus-accent-btn-gradient)',
            color: '#F8FAFC',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            borderRadius: '6px',
            padding: '7px 12px',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <PlusCircle size={13} /> {t('ui.addBtn')}
        </button>
      </form>
    </section>
  );
};
