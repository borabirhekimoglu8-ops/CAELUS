/**
 * CAELUS OS — Görev 25: 5 Kartlık "Yönetici Hikâye Oynatıcısı" (`ExecutiveStoryboard.tsx`)
 *
 * Tek tıkla 5 adımlık temiz yönetim kurulu hikâyesi oynatır:
 *   1. Durum → 2. Rakip Hamlesi → 3. Gizli Risk → 4. Fırsat → 5. Önerilen Tek Karar
 */

import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Presentation } from 'lucide-react';
import { useI18n } from '../../i18n';

export type StoryCardStepId = 'situation' | 'competitor_move' | 'hidden_risk' | 'opportunity' | 'single_decision';

export interface ExecutiveStoryCard {
  stepNumber: 1 | 2 | 3 | 4 | 5;
  id: StoryCardStepId;
  stageLabelTr: string;
  headlineTr: string;
  narrativeTr: string;
  primaryMetricLabelTr: string;
  primaryMetricValue: string;
  accentColor: string;
}

export function buildDefaultExecutiveStory(params?: {
  corridorLabel?: string;
  annualEbitdaEur?: number;
  competitorCutFareEur?: number;
  redTeamRiskEur?: number;
  whiteSpaceGainEur?: number;
}): [
  ExecutiveStoryCard,
  ExecutiveStoryCard,
  ExecutiveStoryCard,
  ExecutiveStoryCard,
  ExecutiveStoryCard,
] {
  const corridor = params?.corridorLabel ?? 'Sığacık (TRSEF) – Samos (GRSMI)';
  const ebitda = params?.annualEbitdaEur ?? 1_240_000;
  const rivalFare = params?.competitorCutFareEur ?? 29;
  const riskEur = params?.redTeamRiskEur ?? 390_000;
  const oppEur = params?.whiteSpaceGainEur ?? 680_000;

  return [
    {
      stepNumber: 1,
      id: 'situation',
      stageLabelTr: '1 / 5 • MEVCUT DURUM',
      headlineTr: `${corridor} hattı yüksek kârlı baz senaryoda ilerliyor`,
      narrativeTr:
        `Günde 2 karşılıklı sefer ve %68 planlanan dolulukla yıllık net işletme kârı ${ebitda.toLocaleString('tr-TR')} € düzeyinde; ` +
        `başabaş doluluk eşiği %26,4 ile güçlü operasyonel tampon sağlıyor.`,
      primaryMetricLabelTr: 'Yıllık Net FAVÖK',
      primaryMetricValue: `${ebitda.toLocaleString('tr-TR')} €`,
      accentColor: '#3730A3',
    },
    {
      stepNumber: 2,
      id: 'competitor_move',
      stageLabelTr: '2 / 5 • RAKİP HAMLESİ',
      headlineTr: `Rakip operatör tek yön tarifeyi ${rivalFare} € bandına çekti`,
      narrativeTr:
        'Hafta içi sabah seferlerinde rakibin agresif fiyat indirimi ve yeni hızlı katamaran girişi gözlemlendi. ' +
        'Çıplak fiyat eşlemek kârlılığı gereksiz eritir; doğrudan web + erken rezervasyon paketiyle yanıt verilmeli.',
      primaryMetricLabelTr: 'Rakip İndirimli Bilet',
      primaryMetricValue: `${rivalFare} €`,
      accentColor: '#3730A3',
    },
    {
      stepNumber: 3,
      id: 'hidden_risk',
      stageLabelTr: '3 / 5 • GİZLİ RİSK',
      headlineTr: 'Meltem iptalleri + yakıt sıçraması çakışırsa nakit tamponu zorlanır',
      narrativeTr:
        `Kırmızı Takım stres testinde eşzamanlı yakıt artışı ve rüzgâr iptalleri kârı ${riskEur.toLocaleString('tr-TR')} € daraltıyor. ` +
        'Pasaport kuyruğundaki 34 dakikalık bekleme aynı gün dönüş memnuniyetini düşürüyor.',
      primaryMetricLabelTr: 'Bileşik Stres Riski',
      primaryMetricValue: `-${riskEur.toLocaleString('tr-TR')} €`,
      accentColor: '#B9331C',
    },
    {
      stepNumber: 4,
      id: 'opportunity',
      stageLabelTr: '4 / 5 • YENİ FIRSAT',
      headlineTr: 'Bakir Pythagorion bağlantısı ve VIP/Pencere ek satışı açık gelir üretiyor',
      narrativeTr:
        `Boş Hat Keşifçisi sıfır rakipli Sığacık–Pythagorion koridorunu ve VIP/pencere kenarı ek gelir katmanını öne çıkarıyor; ` +
        `mevcut gemiyle ek ${oppEur.toLocaleString('tr-TR')} € yıllık FAVÖK potansiyeli mevcut.`,
      primaryMetricLabelTr: 'Ek Gelir Potansiyeli',
      primaryMetricValue: `+${oppEur.toLocaleString('tr-TR')} €`,
      accentColor: '#3730A3',
    },
    {
      stepNumber: 5,
      id: 'single_decision',
      stageLabelTr: '5 / 5 • ÖNERİLEN TEK KARAR',
      headlineTr: 'Yakıtın %45’ini sabitle, 48 saat e-Manifesto + VIP/Paket fiyatlamasına geç',
      narrativeTr:
        'Bilet fiyatını kırmadan doğrudan web paketleri ve Salı-Çarşamba hedefli otel kontenjanlarıyla doluluğu koruyun; ' +
        'yakıt korumasıyla aşağı yönlü riski kapatıp sezona net nakit fazlasıyla girin.',
      primaryMetricLabelTr: 'Onay İçin Net Kazanç',
      primaryMetricValue: `+${Math.round(oppEur * 0.65).toLocaleString('tr-TR')} € / Yıl`,
      accentColor: '#3730A3',
    },
  ];
}

export const ExecutiveStoryboard: React.FC<{
  cards?: ReturnType<typeof buildDefaultExecutiveStory>;
}> = ({ cards }) => {
  const { t } = useI18n();
  const story = cards ?? buildDefaultExecutiveStory();
  const [index, setIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);

  useEffect(() => {
    if (!autoPlay) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % story.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [autoPlay, story.length]);

  const current = story[index];

  return (
    <section
      data-testid="executive-storyboard"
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
          <Presentation size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.execStoryboardTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.execStoryboardSubtitle')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            data-testid="story-prev-btn"
            onClick={() => setIndex((i) => (i - 1 + story.length) % story.length)}
            aria-label={t('ui.prevCardAria')}
            style={{ background: 'rgba(11, 20, 38, 0.84)', color: '#CBD5E1', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            data-testid="story-play-btn"
            onClick={() => setAutoPlay((v) => !v)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'var(--caelus-accent-btn-gradient)', color: '#F8FAFC', border: '1px solid rgba(56, 189, 248, 0.45)', borderRadius: '6px', padding: '6px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
          >
            {autoPlay ? <Pause size={12} /> : <Play size={12} />}
            <span>{autoPlay ? 'Duraklat' : 'Oynat'}</span>
          </button>
          <button
            type="button"
            data-testid="story-next-btn"
            onClick={() => setIndex((i) => (i + 1) % story.length)}
            aria-label={t('ui.nextCardAria')}
            style={{ background: 'rgba(11, 20, 38, 0.84)', color: '#CBD5E1', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {/* 5 Adım Çubuğu */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
        {story.map((c, idx) => (
          <button
            key={c.id}
            type="button"
            data-testid={`story-step-${c.stepNumber}`}
            onClick={() => setIndex(idx)}
            style={{
              padding: '6px 6px',
              borderRadius: '6px',
              border: idx === index ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 179, 214, 0.16)',
              background: idx === index ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
              color: idx === index ? '#F8FAFC' : '#CBD5E1',
              fontSize: '10.5px',
              fontWeight: idx === index ? 700 : 500,
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            {c.stageLabelTr}
          </button>
        ))}
      </div>

      {/* Aktif Hikâye Kartı */}
      <article
        data-testid="story-active-card"
        style={{
          background: 'rgba(11, 20, 38, 0.84)',
          border: '1px solid rgba(148, 179, 214, 0.16)',
          borderLeft: `4px solid ${current.accentColor}`,
          borderRadius: '9px',
          padding: '16px',
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          gap: '16px',
          alignItems: 'center',
        }}
      >
        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#38BDF8', letterSpacing: '0.04em' }}>
            {current.stageLabelTr}
          </div>
          <h4 style={{ margin: '6px 0 8px', fontSize: '17px', color: '#F1F5F9' }}>{current.headlineTr}</h4>
          <p style={{ margin: 0, fontSize: '12.5px', color: '#CBD5E1', lineHeight: 1.55 }}>{current.narrativeTr}</p>
        </div>
        <div style={{ background: 'rgba(15, 25, 45, 0.88)', border: '1px solid rgba(56, 189, 248, 0.35)', borderRadius: '8px', padding: '12px 16px', textAlign: 'right', minWidth: '170px' }}>
          <div style={{ fontSize: '10.5px', color: '#94A3B8' }}>{current.primaryMetricLabelTr}</div>
          <div style={{ fontSize: '21px', fontWeight: 700, color: '#F1F5F9', marginTop: '4px' }}>
            {current.primaryMetricValue}
          </div>
        </div>
      </article>
    </section>
  );
};
