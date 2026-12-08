/**
 * CAELUS OS — Görev 26: Acente & Yolcu Kaçağı (Churn) Radarı (`RetentionLeakRadar.tsx`)
 *
 * Son 30 günde hacmini rakibe kaydıran acenteleri, rakibin küçük fiyat farkıyla öne
 * geçtiği sefer saatlerini ve tekrar gelmeyen yolcu segmentlerini tek radar ekranında yakalar.
 */

import React, { useMemo, useState } from 'react';
import { Radar, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../i18n';

export type ChurnLeakCategory = 'agency_shift' | 'price_gap_hour' | 'non_returning_segment';

export interface RetentionLeakSignal {
  id: string;
  category: ChurnLeakCategory;
  categoryLabelTr: string;
  entityNameTr: string;
  metricDropTr: string;
  monthlyRevenueAtRiskEur: number;
  rootCauseTr: string;
  winBackActionTr: string;
  severity: 'Kritik' | 'Yüksek' | 'Orta';
}

export const INITIAL_RETENTION_LEAKS: readonly RetentionLeakSignal[] = [
  {
    id: 'leak-ag-1',
    category: 'agency_shift',
    categoryLabelTr: 'Acente Hacim Kayması (30 Gün)',
    entityNameTr: 'Ege Güneşi Turizm & Bilet Acentesi',
    metricDropTr: '-38% bilet hacmi (410 → 254 pax/ay)',
    monthlyRevenueAtRiskEur: 14800,
    rootCauseTr: 'Rakip operatör son 3 haftada +%3 kademeli komisyon ve 7 gün geç ödeme vadesi sundu.',
    winBackActionTr: 'Haftalık 100 koltuk üstü +%2 performans primi ve anında B2B teklif kiti gönderin.',
    severity: 'Kritik',
  },
  {
    id: 'leak-hr-1',
    category: 'price_gap_hour',
    categoryLabelTr: 'Küçük Fiyat Farklı Saat Kaçağı',
    entityNameTr: 'Salı & Perşembe 08:00 Sığacık Kalkışı',
    metricDropTr: 'Rakip 3 € daha ucuz (35 € vs 38 €)',
    monthlyRevenueAtRiskEur: 11200,
    rootCauseTr: 'Fiyat hassas günübirlikçi aramalarında ilk ekranda 3 € fark nedeniyle %22 tıklama kaybı.',
    winBackActionTr: 'Sadece Salı-Perşembe web erken alımında ücretsiz kahve + 35 € eşleme kampanyası açın.',
    severity: 'Yüksek',
  },
  {
    id: 'leak-seg-1',
    category: 'non_returning_segment',
    categoryLabelTr: 'Tekrar Gelmeyen Yolcu Segmenti',
    entityNameTr: 'İlk Kez Geçen Hafta Sonu Günübirlikçileri',
    metricDropTr: '90 gün tekrar dönüş oranı %11 (hedef %28)',
    monthlyRevenueAtRiskEur: 9400,
    rootCauseTr: 'Samos varışında 34 dakikalık pasaport kuyruğu ve dönüş hatırlatma kuponu eksikliği.',
    winBackActionTr: 'Sefer sonrası 48 saat içinde e-posta/WhatsApp ile %10 ikinci geçiş kuponu gönderin.',
    severity: 'Yüksek',
  },
  {
    id: 'leak-ag-2',
    category: 'agency_shift',
    categoryLabelTr: 'Acente Hacim Kayması (30 Gün)',
    entityNameTr: 'İzmir Marina Kurumsal Seyahat',
    metricDropTr: '-24% iş yolcusu rezervasyonu',
    monthlyRevenueAtRiskEur: 6100,
    rootCauseTr: 'Akşam 17:30 dönüşünde VIP sessiz salon kontenjanı erken tükendi.',
    winBackActionTr: 'Kurumsal acenteler için sefer başı 8 garantili VIP koltuk ayırın.',
    severity: 'Orta',
  },
];

export function summarizeRetentionLeaks(signals: readonly RetentionLeakSignal[]): {
  totalMonthlyAtRiskEur: number;
  criticalCount: number;
  byCategoryCount: Record<ChurnLeakCategory, number>;
} {
  const byCategoryCount: Record<ChurnLeakCategory, number> = {
    agency_shift: 0,
    price_gap_hour: 0,
    non_returning_segment: 0,
  };
  let totalMonthlyAtRiskEur = 0;
  let criticalCount = 0;

  for (const s of signals) {
    totalMonthlyAtRiskEur += s.monthlyRevenueAtRiskEur;
    if (s.severity === 'Kritik') criticalCount++;
    byCategoryCount[s.category]++;
  }

  return { totalMonthlyAtRiskEur, criticalCount, byCategoryCount };
}

export const RetentionLeakRadar: React.FC<{
  signals?: readonly RetentionLeakSignal[];
}> = ({ signals = INITIAL_RETENTION_LEAKS }) => {
  const { t } = useI18n();
  const [filter, setFilter] = useState<'all' | ChurnLeakCategory>('all');
  const [activatedIds, setActivatedIds] = useState<string[]>([]);

  const summary = useMemo(() => summarizeRetentionLeaks(signals), [signals]);
  const visible = useMemo(
    () => (filter === 'all' ? signals : signals.filter((s) => s.category === filter)),
    [signals, filter]
  );

  return (
    <section
      data-testid="retention-leak-radar"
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
          <Radar size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.retentionLeakTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.retentionLeakSubtitle')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div data-testid="retention-at-risk-total" style={{ color: '#FCA5A5', fontWeight: 700 }}>
            {t('ui.monthlyRevenueAtRisk')} {summary.totalMonthlyAtRiskEur.toLocaleString('tr-TR')} €
          </div>
          <div style={{ color: '#94A3B8' }}>{summary.criticalCount} {t('ui.criticalLeakSignals')}</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {(
          [
            { id: 'all', label: `Tümü (${signals.length})` },
            { id: 'agency_shift', label: `Acente Kayması (${summary.byCategoryCount.agency_shift})` },
            { id: 'price_gap_hour', label: `Fiyat Farklı Saat (${summary.byCategoryCount.price_gap_hour})` },
            { id: 'non_returning_segment', label: `Dönmeyen Segment (${summary.byCategoryCount.non_returning_segment})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            style={{
              padding: '5px 9px',
              borderRadius: '6px',
              border: filter === tab.id ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 179, 214, 0.22)',
              background: filter === tab.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
              color: filter === tab.id ? '#F8FAFC' : '#CBD5E1',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {visible.map((sig) => {
          const done = activatedIds.includes(sig.id);
          return (
            <div
              key={sig.id}
              data-testid={`retention-leak-${sig.id}`}
              style={{
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid rgba(148, 179, 214, 0.16)',
                borderLeft: `3px solid ${sig.severity === 'Kritik' ? '#F87171' : '#38BDF8'}`,
                borderRadius: '8px',
                padding: '10px 12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <ShieldAlert size={13} color={sig.severity === 'Kritik' ? '#F87171' : '#38BDF8'} />
                  <span>{sig.entityNameTr}</span>
                </div>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#FCA5A5' }}>
                  -{sig.monthlyRevenueAtRiskEur.toLocaleString('tr-TR')} {t('ui.eurPerMonth')}
                </span>
              </div>
              <div style={{ fontSize: '11px', color: '#CBD5E1', marginTop: '3px' }}>
                <strong>{sig.categoryLabelTr}:</strong> {sig.metricDropTr} — {sig.rootCauseTr}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '7px', gap: '8px' }}>
                <span style={{ fontSize: '11px', color: '#94A3B8' }}>
                  <strong style={{ color: '#38BDF8' }}>{t('ui.winbackLabel')}</strong> {sig.winBackActionTr}
                </span>
                <button
                  type="button"
                  onClick={() => setActivatedIds((prev) => (prev.includes(sig.id) ? prev : [...prev, sig.id]))}
                  style={{
                    background: done ? 'rgba(16, 185, 129, 0.20)' : 'var(--caelus-accent-btn-gradient)',
                    color: done ? '#34D399' : '#F8FAFC',
                    border: done ? '1px solid rgba(52, 211, 153, 0.4)' : '1px solid rgba(56, 189, 248, 0.45)',
                    borderRadius: '6px',
                    padding: '5px 9px',
                    fontSize: '10.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {done ? 'Aksiyon Kaydedildi' : 'Geri Kazanımı Başlat'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
