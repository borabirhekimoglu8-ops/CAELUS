/**
 * CAELUS OS — Görev 25: 5 Kartlık "Yönetici Hikâye Oynatıcısı" (`ExecutiveStoryboard.tsx`)
 *
 * Tek tıkla 5 adımlık temiz yönetim kurulu hikâyesi oynatır:
 *   1. Durum → 2. Rakip Hamlesi → 3. Gizli Risk → 4. Fırsat → 5. Önerilen Tek Karar
 */

import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Presentation } from 'lucide-react';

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
      accentColor: '#0C539B',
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
      accentColor: '#B4996F',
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
      accentColor: '#0C539B',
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
      accentColor: '#B4996F',
    },
  ];
}

export const ExecutiveStoryboard: React.FC<{
  cards?: ReturnType<typeof buildDefaultExecutiveStory>;
}> = ({ cards }) => {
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
        background: '#07131C',
        color: '#F0ECE2',
        border: '1px solid #3B4A59',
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
          <Presentation size={18} color="#E5CE9F" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F0ECE2' }}>
              5 Kartlık Yönetici Hikâye Oynatıcısı
            </h3>
            <div style={{ fontSize: '11.5px', color: '#CFCFCF' }}>
              Durum → Rakip Hamlesi → Gizli Risk → Fırsat → Önerilen Tek Karar
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            data-testid="story-prev-btn"
            onClick={() => setIndex((i) => (i - 1 + story.length) % story.length)}
            aria-label="Önceki kart"
            style={{ background: '#030A0E', color: '#E5CE9F', border: '1px solid #3B4A59', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            data-testid="story-play-btn"
            onClick={() => setAutoPlay((v) => !v)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#0C539B', color: '#F8FAFC', border: 'none', borderRadius: '6px', padding: '6px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
          >
            {autoPlay ? <Pause size={12} /> : <Play size={12} />}
            <span>{autoPlay ? 'Duraklat' : 'Oynat'}</span>
          </button>
          <button
            type="button"
            data-testid="story-next-btn"
            onClick={() => setIndex((i) => (i + 1) % story.length)}
            aria-label="Sonraki kart"
            style={{ background: '#030A0E', color: '#E5CE9F', border: '1px solid #3B4A59', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}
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
              border: `1px solid ${idx === index ? '#E5CE9F' : '#2A3A4A'}`,
              background: idx === index ? '#0C539B' : '#030A0E',
              color: idx === index ? '#F8FAFC' : '#CFCFCF',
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
          background: '#030A0E',
          border: '1px solid #3B4A59',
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
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#E5CE9F', letterSpacing: '0.04em' }}>
            {current.stageLabelTr}
          </div>
          <h4 style={{ margin: '6px 0 8px', fontSize: '17px', color: '#F0ECE2' }}>{current.headlineTr}</h4>
          <p style={{ margin: 0, fontSize: '12.5px', color: '#CFCFCF', lineHeight: 1.55 }}>{current.narrativeTr}</p>
        </div>
        <div style={{ background: '#07131C', border: '1px solid #B4996F', borderRadius: '8px', padding: '12px 16px', textAlign: 'right', minWidth: '170px' }}>
          <div style={{ fontSize: '10.5px', color: '#CFCFCF' }}>{current.primaryMetricLabelTr}</div>
          <div style={{ fontSize: '21px', fontWeight: 700, color: '#E5CE9F', marginTop: '4px' }}>
            {current.primaryMetricValue}
          </div>
        </div>
      </article>
    </section>
  );
};
