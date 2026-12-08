/**
 * CAELUS OS — Görev 27: Kişisel "Karar Hafızası & Tahmin Karnesi" (`DecisionAccuracyCard.tsx`)
 *
 * Önceki fiyat, hat veya kampanya kararlarının o günkü tahmini ile gerçekleşen sonucunu
 * kıyaslayıp kişisel isabet oranını ve iyimserlik/kötümserlik sapmasını gösterir.
 */

import React, { useMemo, useState } from 'react';
import { Award, PlusCircle, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { useI18n } from '../../i18n';

export type DecisionRecordCategory = 'Fiyat / Tarife' | 'Yeni Hat / Frekans' | 'Kampanya / Acente';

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
  meanSignedBiasEur: number; // Pozitif = gerçekleşen tahminden yüksek (temkinli), Negatif = iyimser sapma
  biasClassificationTr: 'İyimser Sapma' | 'Temkinli (Kötümser) Sapma' | 'Dengeli Kalibrasyon';
  coachingAdviceTr: string;
}

export const INITIAL_DECISION_OUTCOMES: readonly PersonalDecisionOutcome[] = [
  {
    id: 'dec-2026-01',
    dateIso: '2026-04-18',
    category: 'Fiyat / Tarife',
    titleTr: 'Hafta sonu tek yön tarifede +3 € dinamik artış',
    corridorCode: 'TRSEF-GRSMI',
    predictedNetImpactEur: 48000,
    actualNetImpactEur: 44200,
    predictedLoadPct: 71,
    actualLoadPct: 68,
  },
  {
    id: 'dec-2026-02',
    dateIso: '2026-05-04',
    category: 'Kampanya / Acente',
    titleTr: 'Otel acentelerine Salı-Çarşamba %12 erken kontenjan',
    corridorCode: 'TRSEF-GRSMI',
    predictedNetImpactEur: 32000,
    actualNetImpactEur: 35600,
    predictedLoadPct: 62,
    actualLoadPct: 66,
  },
  {
    id: 'dec-2026-03',
    dateIso: '2026-05-22',
    category: 'Yeni Hat / Frekans',
    titleTr: 'Cuma akşam 18:00 ek sefer açılışı',
    corridorCode: 'TRKUS-GRSMI',
    predictedNetImpactEur: 64000,
    actualNetImpactEur: 51500,
    predictedLoadPct: 74,
    actualLoadPct: 63,
  },
  {
    id: 'dec-2026-04',
    dateIso: '2026-06-02',
    category: 'Fiyat / Tarife',
    titleTr: 'VIP salon & öncelikli biniş +14 € paketi',
    corridorCode: 'TRSEF-GRSMI',
    predictedNetImpactEur: 27000,
    actualNetImpactEur: 28900,
    predictedLoadPct: 68,
    actualLoadPct: 69,
  },
];

export function evaluateDecisionAccuracy(
  records: readonly PersonalDecisionOutcome[]
): DecisionAccuracyMetrics {
  if (records.length === 0) {
    return {
      totalDecisions: 0,
      hitCount: 0,
      hitRatePct: 0,
      meanAbsoluteErrorPct: 0,
      meanSignedBiasEur: 0,
      biasClassificationTr: 'Dengeli Kalibrasyon',
      coachingAdviceTr: 'Henüz değerlendirilen karar yok; ilk karar sonucunu kaydedin.',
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

  let biasClassificationTr: DecisionAccuracyMetrics['biasClassificationTr'] = 'Dengeli Kalibrasyon';
  let coachingAdviceTr =
    'Tahminleriniz gerçekleşen sonuçlarla ±%15 bandında dengeli seyrediyor; mevcut varsayım seti güvenilir.';

  if (meanSignedBiasEur <= -2500) {
    biasClassificationTr = 'İyimser Sapma';
    coachingAdviceTr = `Ortalama tahmininiz gerçekleşenin ${Math.abs(meanSignedBiasEur).toLocaleString('tr-TR')} € üzerinde kalıyor. Yeni hat/frekans kararlarında doluluk varsayımını 4–6 puan daha temkinli alın.`;
  } else if (meanSignedBiasEur >= 2500) {
    biasClassificationTr = 'Temkinli (Kötümser) Sapma';
    coachingAdviceTr = `Gerçekleşen kâr tahmininizin ortalama +${meanSignedBiasEur.toLocaleString('tr-TR')} € üzerinde; kârlı kampanya fırsatlarında daha cesur kapasite açabilirsiniz.`;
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
  const { t } = useI18n();
  const [records, setRecords] = useState<PersonalDecisionOutcome[]>([...initialRecords]);
  const [titleInput, setTitleInput] = useState('');
  const [predInput, setPredInput] = useState('40000');
  const [actInput, setActInput] = useState('37500');

  const metrics = useMemo(() => evaluateDecisionAccuracy(records), [records]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim()) return;
    const next: PersonalDecisionOutcome = {
      id: `dec-${Date.now()}`,
      dateIso: new Date().toISOString().slice(0, 10),
      category: 'Fiyat / Tarife',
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
            %{metrics.hitRatePct}
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>
            {metrics.hitCount} / {metrics.totalDecisions} {t('ui.decisionsAccurateSuffix')}
          </div>
        </div>

        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '11px', borderRadius: '8px', borderTop: '3px solid #6366F1' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.meanAbsErrorTitle')}</div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: '#F1F5F9', marginTop: '4px' }}>
            %{metrics.meanAbsoluteErrorPct}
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
            {metrics.meanSignedBiasEur.toLocaleString('tr-TR')} €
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
          {records.map((r) => {
            const diff = r.actualNetImpactEur - r.predictedNetImpactEur;
            return (
              <tr key={r.id} style={{ borderBottom: '1px solid rgba(148, 179, 214, 0.12)' }}>
                <td style={{ padding: '6px', color: '#F1F5F9' }}>
                  <div>{r.titleTr}</div>
                  <div style={{ fontSize: '10.5px', color: '#94A3B8' }}>{r.dateIso} • {r.category} • {r.corridorCode}</div>
                </td>
                <td style={{ padding: '6px', textAlign: 'right', color: '#CBD5E1' }}>
                  {r.predictedNetImpactEur.toLocaleString('tr-TR')} €
                </td>
                <td style={{ padding: '6px', textAlign: 'right', color: '#F1F5F9', fontWeight: 600 }}>
                  {r.actualNetImpactEur.toLocaleString('tr-TR')} €
                </td>
                <td style={{ padding: '6px', textAlign: 'right', color: diff >= 0 ? '#34D399' : '#FCA5A5', fontWeight: 700 }}>
                  {diff >= 0 ? '+' : ''}
                  {diff.toLocaleString('tr-TR')} €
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
