import React from 'react';
import { ShieldAlert, Activity } from 'lucide-react';

interface GlobalChokepointCard {
  nameTr: string;
  regionTr: string;
  trafficStatusTr: string;
  waitHoursNorthbound: number;
  waitHoursSouthbound: number;
  surfaceCurrentKnots: number;
  dailyTransits: number;
  riskLevel: 'normal' | 'elevated' | 'high';
  noteTr: string;
}

const GLOBAL_CHOKEPOINTS_LIVE: readonly GlobalChokepointCard[] = [
  {
    nameTr: 'Panama Kanalı (Neopanamax & Gatun)',
    regionTr: 'Atlantik – Pasifik Kıtalararası Geçidi',
    trafficStatusTr: 'Rezervasyonlu Düzenli Geçiş',
    waitHoursNorthbound: 6.4,
    waitHoursSouthbound: 5.8,
    surfaceCurrentKnots: 0.8,
    dailyTransits: 36,
    riskLevel: 'normal',
    noteTr: 'Gatun Gölü su kotu mevsim normallerinde; azami 15.2 m su çekimi sınırı tam kapasite açık.',
  },
  {
    nameTr: 'Süveyş Kanalı ve Babülmendep Hattı',
    regionTr: 'Kızıldeniz – Akdeniz Küresel Koridoru',
    trafficStatusTr: 'Yüksek Sigorta Primi & Ümit Burnu Kayması',
    waitHoursNorthbound: 14.0,
    waitHoursSouthbound: 16.5,
    surfaceCurrentKnots: 1.4,
    dailyTransits: 44,
    riskLevel: 'high',
    noteTr: 'Konteyner ve LNG hatlarının bir bölümü Ümit Burnu rotasına yönelerek +10 gün seyir süresi ekliyor.',
  },
  {
    nameTr: 'Malakka ve Singapur Boğazları',
    regionTr: 'Hint Okyanusu – Güney Çin Denizi',
    trafficStatusTr: 'Yüksek Yoğunluklu Trafik Ayrım Düzeni',
    waitHoursNorthbound: 1.8,
    waitHoursSouthbound: 2.2,
    surfaceCurrentKnots: 2.1,
    dailyTransits: 235,
    riskLevel: 'elevated',
    noteTr: 'Derin su çekimli tanker ve konteyner gemileri için en az 3.5 m karina altı açıklık kuralı aktif.',
  },
  {
    nameTr: 'Cebelitarık, Dover ve Türk Boğazları',
    regionTr: 'Avrupa – Atlantik – Karadeniz Kapıları',
    trafficStatusTr: 'Çift Yönlü Kesintisiz Akış',
    waitHoursNorthbound: 2.9,
    waitHoursSouthbound: 2.4,
    surfaceCurrentKnots: 3.1,
    dailyTransits: 310,
    riskLevel: 'normal',
    noteTr: 'Kılavuzluk ve gemi trafik hizmetleri tam kapasitede; düşük kükürtlü yakıt denetimleri devrede.',
  },
];

const GLOBAL_MARITIME_ALERTS = [
  {
    code: 'KÜRESEL KANAL BİLDİRİMİ #PAN-2026/14',
    zone: 'Panama Kanalı – Balboa / Cristobal Havuzları',
    summary: 'Yüksek tonajlı gemiler için 14 gün önceden geçiş slotu bildirimiyle bekleme süresi 6 saatin altına düşürüldü.',
    severity: 'Bilgi',
  },
  {
    code: 'OKYANUS METEOROLOJİ #NATL-2026/29',
    zone: 'Kuzey Atlantik (Rotterdam – New York Büyük Daire Hattı)',
    summary: '48°K kuzeyinde 4.2 m soluğan dalga kuşağı; güney kademe rotasıyla yakıt tüketiminde %4.5 tasarruf sağlanıyor.',
    severity: 'Orta Öncelik',
  },
  {
    code: 'KÜRESEL İKMAL PİYASASI #SIN-RTM-08',
    zone: 'Singapur / Rotterdam / Fujairah Yakıt Merkezleri',
    summary: 'Küresel düşük kükürtlü deniz yakıtı makası 785–825 €/ton aralığında dengeli seyrediyor.',
    severity: 'Bilgi',
  },
];

export const WorldMonitorTab: React.FC = () => {
  return (
    <div
      data-testid="worldmonitor-tab"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        paddingBottom: '28px',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(180px, 1fr))',
          gap: '14px',
        }}
      >
        {[
          { label: 'Küresel Stratejik Boğaz Geçişi', val: '625 Gemi/Gün', sub: '8 ana küresel su yolu toplamı' },
          { label: 'Kıtalararası Ana Liman Durumu', val: 'Açık & Aktif', sub: '6 kıtada kesintisiz gümrük' },
          { label: 'Küresel Deniz Dizeli Ortalaması', val: '812 €/ton', sub: 'Rotterdam / Singapur ortalaması' },
          { label: 'Uluslararası Liman Güvenliği', val: 'Seviye 1', sub: 'Standart küresel liman emniyeti' },
        ].map((kpi, idx) => (
          <div
            key={idx}
            className="caelus-frosted-panel"
            style={{
              borderRadius: '12px',
              padding: '16px 18px',
            }}
          >
            <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>{kpi.label}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--caelus-ink-primary)', margin: '6px 0 4px' }}>
              {kpi.val}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--caelus-accent-cyan)' }}>{kpi.sub}</div>
          </div>
        ))}
      </div>

      <div
        className="caelus-frosted-panel"
        style={{
          borderRadius: '14px',
          padding: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '14px' }}>
          <Activity size={18} color="var(--caelus-accent-cyan)" />
          <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
            Küresel Stratejik Kanallar, Boğazlar ve Su Yolu İstatistikleri
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}>
          {GLOBAL_CHOKEPOINTS_LIVE.map((st) => (
            <div
              key={st.nameTr}
              style={{
                background: 'rgba(11, 20, 38, 0.78)',
                border: '1px solid var(--caelus-border-subtle)',
                borderLeft: `4px solid ${
                  st.riskLevel === 'high'
                    ? '#F87171'
                    : st.riskLevel === 'elevated'
                      ? '#FBBF24'
                      : '#38BDF8'
                }`,
                borderRadius: '10px',
                padding: '14px 16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>{st.nameTr}</div>
                  <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>{st.regionTr}</div>
                </div>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background:
                      st.riskLevel === 'high'
                        ? 'rgba(239, 68, 68, 0.16)'
                        : 'rgba(56, 189, 248, 0.14)',
                    color: st.riskLevel === 'high' ? '#F87171' : '#7DD3FC',
                  }}
                >
                  {st.trafficStatusTr}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '8px',
                  margin: '12px 0',
                  fontSize: '12px',
                }}
              >
                <div style={{ background: 'rgba(15, 25, 45, 0.72)', border: '1px solid var(--caelus-border-subtle)', padding: '7px 9px', borderRadius: '7px' }}>
                  <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>Giriş / Çıkış Bekleme</div>
                  <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>
                    {st.waitHoursNorthbound} sa / {st.waitHoursSouthbound} sa
                  </div>
                </div>
                <div style={{ background: 'rgba(15, 25, 45, 0.72)', border: '1px solid var(--caelus-border-subtle)', padding: '7px 9px', borderRadius: '7px' }}>
                  <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>Yüzey Akıntısı</div>
                  <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>{st.surfaceCurrentKnots} kn</div>
                </div>
                <div style={{ background: 'rgba(15, 25, 45, 0.72)', border: '1px solid var(--caelus-border-subtle)', padding: '7px 9px', borderRadius: '7px' }}>
                  <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>Günlük Geçiş</div>
                  <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 700 }}>{st.dailyTransits}</div>
                </div>
              </div>

              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)', lineHeight: 1.5 }}>{st.noteTr}</div>
            </div>
          ))}
        </div>
      </div>

      <div
        className="caelus-frosted-panel"
        style={{
          borderRadius: '14px',
          padding: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
          <ShieldAlert size={18} color="var(--caelus-accent-cyan)" />
          <span style={{ fontSize: '15.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
            Küresel Denizcilik Duyuruları ve Okyanus Hat Etkileri
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {GLOBAL_MARITIME_ALERTS.map((al) => (
            <div
              key={al.code}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
                background: 'rgba(11, 20, 38, 0.78)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '9px',
                padding: '12px 15px',
              }}
            >
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--caelus-accent-cyan)' }}>
                  {al.code} • <span style={{ color: 'var(--caelus-ink-primary)' }}>{al.zone}</span>
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)', marginTop: '3px' }}>{al.summary}</div>
              </div>
              <span
                style={{
                  whiteSpace: 'nowrap',
                  fontSize: '11px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  background: 'rgba(56, 189, 248, 0.14)',
                  color: '#7DD3FC',
                }}
              >
                {al.severity}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
