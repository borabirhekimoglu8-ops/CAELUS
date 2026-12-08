/**
 * CAELUS OS — Görev 20: Yolcu Deneyimi & Temas Noktası Haritası (`PassengerJourneyMap.tsx`)
 *
 * Bilet alımı → liman girişi → pasaport kuyruğu → biniş → gemi içi harcama → varış transferi
 * adımlarındaki bekleme süresi, memnuniyet puanı ve darboğaz etkisini gösterir.
 */

import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, Footprints } from 'lucide-react';
import { useI18n } from '../../i18n';

export interface PassengerJourneyStage {
  id: string;
  order: number;
  labelTr: string;
  avgWaitMinutes: number;
  targetWaitMinutes: number;
  satisfactionScore: number; // 0-100
  ancillarySpendEurPerPax: number;
  improvementActionTr: string;
}

export interface JourneyBottleneckAudit {
  totalWaitMinutes: number;
  avgSatisfactionScore: number;
  primaryBottleneck: PassengerJourneyStage;
  totalAncillaryEurPerPax: number;
  recoverableWaitMinutes: number;
}

export const DEFAULT_PASSENGER_JOURNEY: readonly PassengerJourneyStage[] = [
  {
    id: 'ticket_purchase',
    order: 1,
    labelTr: '1. Bilet Alımı',
    avgWaitMinutes: 4,
    targetWaitMinutes: 3,
    satisfactionScore: 86,
    ancillarySpendEurPerPax: 2.5,
    improvementActionTr: 'Tek ekranlı QR bilet ve pasaport tarama ile ödeme süresini 2 dakikanın altına çekin.',
  },
  {
    id: 'port_entry',
    order: 2,
    labelTr: '2. Liman Girişi',
    avgWaitMinutes: 11,
    targetWaitMinutes: 6,
    satisfactionScore: 74,
    ancillarySpendEurPerPax: 0,
    improvementActionTr: 'Acente grupları ve bireysel yolcular için ayrılmış hızlı giriş şeridi açın.',
  },
  {
    id: 'passport_queue',
    order: 3,
    labelTr: '3. Pasaport Kuyruğu',
    avgWaitMinutes: 34,
    targetWaitMinutes: 12,
    satisfactionScore: 52,
    ancillarySpendEurPerPax: 0,
    improvementActionTr: 'Kalkıştan 48 saat önce e-Manifesto ve kapıda vize ön onayıyla gişe işlem süresini %55 kısaltın.',
  },
  {
    id: 'boarding',
    order: 4,
    labelTr: '4. Gemiye Biniş',
    avgWaitMinutes: 9,
    targetWaitMinutes: 6,
    satisfactionScore: 81,
    ancillarySpendEurPerPax: 1.8,
    improvementActionTr: 'VIP ve öncelikli biniş koridoruyla iki koldan rampa binişi uygulayın.',
  },
  {
    id: 'onboard_spend',
    order: 5,
    labelTr: '5. Gemi İçi Harcama',
    avgWaitMinutes: 6,
    targetWaitMinutes: 4,
    satisfactionScore: 83,
    ancillarySpendEurPerPax: 9.4,
    improvementActionTr: 'Koltuktan QR sipariş ve gümrüksüz ön sipariş paketiyle yolcu başı yan geliri +3,5 € artırın.',
  },
  {
    id: 'arrival_transfer',
    order: 6,
    labelTr: '6. Varış Transferi',
    avgWaitMinutes: 18,
    targetWaitMinutes: 8,
    satisfactionScore: 68,
    ancillarySpendEurPerPax: 4.2,
    improvementActionTr: 'Bilete entegre ada servisi ve önceden eşleştirilmiş transfer araçlarıyla rıhtım beklemesini azaltın.',
  },
];

export function analyzePassengerJourney(
  stages: readonly PassengerJourneyStage[]
): JourneyBottleneckAudit {
  const totalWaitMinutes = stages.reduce((s, st) => s + st.avgWaitMinutes, 0);
  const avgSatisfactionScore = Number(
    (stages.reduce((s, st) => s + st.satisfactionScore, 0) / Math.max(1, stages.length)).toFixed(1)
  );
  const totalAncillaryEurPerPax = Number(
    stages.reduce((s, st) => s + st.ancillarySpendEurPerPax, 0).toFixed(2)
  );
  const recoverableWaitMinutes = stages.reduce(
    (s, st) => s + Math.max(0, st.avgWaitMinutes - st.targetWaitMinutes),
    0
  );

  // En büyük darboğaz: hedef bekleme aşımı + memnuniyet düşüşü birleşik puanı
  const primaryBottleneck = [...stages].sort((a, b) => {
    const scoreA = (a.avgWaitMinutes - a.targetWaitMinutes) * 2 + (100 - a.satisfactionScore);
    const scoreB = (b.avgWaitMinutes - b.targetWaitMinutes) * 2 + (100 - b.satisfactionScore);
    return scoreB - scoreA;
  })[0];

  return {
    totalWaitMinutes,
    avgSatisfactionScore,
    primaryBottleneck,
    totalAncillaryEurPerPax,
    recoverableWaitMinutes,
  };
}

export const PassengerJourneyMap: React.FC<{
  initialStages?: readonly PassengerJourneyStage[];
}> = ({ initialStages = DEFAULT_PASSENGER_JOURNEY }) => {
  const { t } = useI18n();
  const [stages, setStages] = useState<PassengerJourneyStage[]>([...initialStages]);
  const [selectedId, setSelectedId] = useState<string>(initialStages[2]?.id ?? initialStages[0].id);

  const audit = useMemo(() => analyzePassengerJourney(stages), [stages]);
  const selected = stages.find((s) => s.id === selectedId) ?? audit.primaryBottleneck;

  return (
    <section
      data-testid="passenger-journey-map"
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
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Footprints size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.paxJourneyTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.paxJourneySubtitle')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div style={{ color: '#F1F5F9', fontWeight: 700 }}>
            {t('ui.totalWaitLabel')} {audit.totalWaitMinutes} {t('ui.minRecoverableOpen')}{audit.recoverableWaitMinutes} {t('ui.minCloseParen')}
          </div>
          <div style={{ color: '#CBD5E1' }}>
            {t('ui.avgSatisfactionLabel')} {audit.avgSatisfactionScore}{t('ui.outOf100Ancillary')} {audit.totalAncillaryEurPerPax} {t('ui.eurPerPaxCompact')}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '6px' }}>
        {stages.map((st, idx) => {
          const isBottleneck = st.id === audit.primaryBottleneck.id;
          const isSelected = st.id === selected.id;
          return (
            <button
              key={st.id}
              type="button"
              data-testid={`journey-stage-${st.id}`}
              onClick={() => setSelectedId(st.id)}
              style={{
                background: isSelected ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
                border: `1px solid ${isBottleneck ? '#F87171' : 'rgba(148, 179, 214, 0.20)'}`,
                borderTop: `3px solid ${isBottleneck ? '#F87171' : '#38BDF8'}`,
                borderRadius: '8px',
                padding: '9px 7px',
                color: isSelected ? '#F8FAFC' : '#F1F5F9',
                textAlign: 'left',
                cursor: 'pointer',
                position: 'relative',
              }}
            >
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: isSelected ? '#F8FAFC' : '#CBD5E1' }}>{st.labelTr}</div>
              <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '4px' }}>{st.avgWaitMinutes} {t('ui.unitDk')}</div>
              <div style={{ fontSize: '10px', color: isSelected ? '#E2E8F0' : '#94A3B8' }}>{t('ui.satisfactionLabel')} {st.satisfactionScore}/100</div>
              {idx < stages.length - 1 && (
                <ArrowRight size={10} color={isSelected ? '#F8FAFC' : '#38BDF8'} style={{ position: 'absolute', right: '4px', top: '8px' }} />
              )}
            </button>
          );
        })}
      </div>

      <div
        data-testid="journey-bottleneck-detail"
        style={{
          background: 'rgba(11, 20, 38, 0.84)',
          border: '1px solid rgba(148, 179, 214, 0.16)',
          borderLeft: '3px solid #F87171',
          borderRadius: '7px',
          padding: '11px 12px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <div>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <AlertCircle size={13} color="#F87171" />
            <span>
              {selected.labelTr} {selected.id === audit.primaryBottleneck.id ? '(1 Numaralı Darboğaz)' : ''}
            </span>
          </div>
          <div style={{ fontSize: '11.5px', color: '#CBD5E1', marginTop: '4px' }}>
            {selected.improvementActionTr}
          </div>
        </div>
        <button
          type="button"
          data-testid="journey-apply-fix-btn"
          onClick={() => {
            setStages((prev) =>
              prev.map((s) =>
                s.id === selected.id
                  ? {
                      ...s,
                      avgWaitMinutes: s.targetWaitMinutes,
                      satisfactionScore: Math.min(96, s.satisfactionScore + 16),
                    }
                  : s
              )
            );
          }}
          style={{
            background: 'var(--caelus-accent-btn-gradient)',
            color: '#F8FAFC',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            borderRadius: '6px',
            padding: '7px 10px',
            fontSize: '11px',
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {t('ui.simulateImprovementBtn')}
        </button>
      </div>
    </section>
  );
};
