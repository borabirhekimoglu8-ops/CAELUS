import React from 'react';
import { ShieldCheck, AlertTriangle, Gauge, Fuel, Network } from 'lucide-react';
import type {
  QuadCoreEvaluationBundle,
  QuadCoreEvaluationInput,
} from '../core/deterministicQuadEngine';

interface RouteSafetyOptimizationDrawerProps {
  evalBundle: QuadCoreEvaluationBundle;
  avgTicketFareEur: number;
  expectedLoadFactorPct: number;
  fuelPriceEurPerTon: number;
  shockScenario: QuadCoreEvaluationInput['shockScenario'];
  onChangeFare: (val: number) => void;
  onChangeLoadFactor: (val: number) => void;
  onChangeFuelPrice: (val: number) => void;
  onChangeShockScenario: (val: QuadCoreEvaluationInput['shockScenario']) => void;
}

export const RouteSafetyOptimizationDrawer: React.FC<RouteSafetyOptimizationDrawerProps> = ({
  evalBundle,
  avgTicketFareEur,
  expectedLoadFactorPct,
  fuelPriceEurPerTon,
  shockScenario,
  onChangeFare,
  onChangeLoadFactor,
  onChangeFuelPrice,
  onChangeShockScenario,
}) => {
  const { safety, optimization, impactGraph } = evalBundle;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* 1. Emniyet ve Kural Doğrulaması */}
      <div
        style={{
          background: '#030A0E',
          border: `1px solid ${safety.overallSafe ? 'rgba(12, 83, 155, 0.55)' : 'rgba(185, 51, 28, 0.7)'}`,
          borderRadius: '11px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#E5CE9F', fontWeight: 700, fontSize: '13px' }}>
            {safety.overallSafe ? (
              <ShieldCheck size={16} color="#E5CE9F" />
            ) : (
              <AlertTriangle size={16} color="#B9331C" />
            )}
            <span>Emniyet ve Kural Doğrulaması</span>
          </div>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              padding: '3px 9px',
              borderRadius: '999px',
              background: safety.overallSafe ? 'rgba(12, 83, 155, 0.28)' : 'rgba(185, 51, 28, 0.28)',
              color: safety.overallSafe ? '#E5CE9F' : '#FFB4A6',
            }}
          >
            {safety.verdictBadgeTr}
          </span>
        </div>

        <p style={{ fontSize: '12px', color: '#ACACAC', margin: '0 0 10px 0', lineHeight: 1.5 }}>
          {safety.executiveSummaryTr}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {safety.clauses.map((cl) => (
            <div
              key={cl.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '11.5px',
                padding: '6px 9px',
                borderRadius: '7px',
                background: 'rgba(7, 19, 28, 0.85)',
                borderLeft: `3px solid ${cl.passed ? '#0C539B' : '#B9331C'}`,
              }}
            >
              <div>
                <div style={{ color: '#CFCFCF', fontWeight: 600 }}>{cl.titleTr}</div>
                <div style={{ color: '#ACACAC', fontSize: '10.5px' }}>{cl.thresholdTextTr}</div>
              </div>
              <span style={{ color: cl.passed ? '#E5CE9F' : '#B9331C', fontWeight: 600 }}>
                {cl.measuredTextTr}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Hız, Sefer Sayısı ve Maliyet Optimizasyonu */}
      <div
        style={{
          background: '#030A0E',
          border: '1px solid rgba(180, 153, 111, 0.25)',
          borderRadius: '11px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#E5CE9F', fontWeight: 700, fontSize: '13px' }}>
            <Gauge size={16} color="#B4996F" />
            <span>Hız ve Sefer Optimizasyonu</span>
          </div>
          <span style={{ fontSize: '10.5px', color: '#B4996F' }}>{optimization.solverStatus}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
          <div style={{ background: '#07131C', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '10.5px', color: '#ACACAC' }}>Önerilen Hız / Süre</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#E5CE9F' }}>
              {optimization.recommendedSpeedKnots} kn • {optimization.oneWayDurationMinutes} dk
            </div>
          </div>
          <div style={{ background: '#07131C', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '10.5px', color: '#ACACAC' }}>Günlük Sefer Sıklığı</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#E5CE9F' }}>
              {optimization.recommendedDailyRoundTrips} Gidiş-Dönüş
            </div>
          </div>
          <div style={{ background: '#07131C', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '10.5px', color: '#ACACAC' }}>Günlük Net Katkı</div>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: optimization.dailyNetOperatingMarginEur >= 0 ? '#E5CE9F' : '#B9331C',
              }}
            >
              {optimization.dailyNetOperatingMarginEur.toLocaleString('tr-TR')} €
            </div>
          </div>
          <div style={{ background: '#07131C', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '10.5px', color: '#ACACAC' }}>Başabaş Doluluk</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#CFCFCF' }}>
              %{optimization.breakevenLoadFactorPct} ({optimization.breakevenPassengersPerLeg} yolcu)
            </div>
          </div>
        </div>

        {/* Karşı-Olgusal Sürgüler */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', fontSize: '11.5px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#CFCFCF' }}>
              <span>Ortalama Tek Yön Bilet Ücreti</span>
              <strong style={{ color: '#E5CE9F' }}>{avgTicketFareEur} €</strong>
            </div>
            <input
              type="range"
              min={20}
              max={85}
              step={1}
              value={avgTicketFareEur}
              onChange={(e) => onChangeFare(Number(e.target.value))}
              style={{ accentColor: '#0C539B' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#CFCFCF' }}>
              <span>Beklenen Doluluk Oranı</span>
              <strong style={{ color: '#E5CE9F' }}>%{expectedLoadFactorPct}</strong>
            </div>
            <input
              type="range"
              min={25}
              max={95}
              step={1}
              value={expectedLoadFactorPct}
              onChange={(e) => onChangeLoadFactor(Number(e.target.value))}
              style={{ accentColor: '#0C539B' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#CFCFCF' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Fuel size={12} color="#B4996F" /> Deniz Dizeli (MGO) Ton Fiyatı
              </span>
              <strong style={{ color: '#E5CE9F' }}>{fuelPriceEurPerTon} €/t</strong>
            </div>
            <input
              type="range"
              min={600}
              max={1250}
              step={10}
              value={fuelPriceEurPerTon}
              onChange={(e) => onChangeFuelPrice(Number(e.target.value))}
              style={{ accentColor: '#B4996F' }}
            />
          </label>
        </div>
      </div>

      {/* 3. Etki ve Paydaş Ağı Senaryoları */}
      <div
        style={{
          background: '#030A0E',
          border: '1px solid rgba(180, 153, 111, 0.25)',
          borderRadius: '11px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#E5CE9F', fontWeight: 700, fontSize: '13px', marginBottom: '10px' }}>
          <Network size={15} color="#0C539B" />
          <span>Etki Ağı ve Stres Senaryosu</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '10px' }}>
          {[
            { id: 'nominal' as const, label: 'Standart Sezon' },
            { id: 'meltem_surge' as const, label: 'Sert Meltem (+2 Bft)' },
            { id: 'bunker_spike' as const, label: 'Yakıt Şoku (+%15)' },
            { id: 'border_queue' as const, label: 'Gümrük Yoğunluğu' },
          ].map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => onChangeShockScenario(sc.id)}
              style={{
                padding: '7px 8px',
                borderRadius: '7px',
                border:
                  shockScenario === sc.id
                    ? '1px solid rgba(229, 206, 159, 0.55)'
                    : '1px solid rgba(180, 153, 111, 0.18)',
                background: shockScenario === sc.id ? '#0C539B' : '#07131C',
                color: shockScenario === sc.id ? '#E5CE9F' : '#CFCFCF',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {sc.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {impactGraph.effects.map((eff, i) => (
            <div
              key={i}
              style={{
                background: '#07131C',
                padding: '8px 10px',
                borderRadius: '8px',
                fontSize: '11.5px',
                borderLeft: `3px solid ${eff.severity === 'high' ? '#B9331C' : eff.severity === 'medium' ? '#B4996F' : '#0C539B'}`,
              }}
            >
              <div style={{ color: '#E5CE9F', fontWeight: 600 }}>
                {eff.nodeNameTr} <span style={{ color: '#ACACAC', fontWeight: 400 }}>• {eff.categoryTr}</span>
              </div>
              <div style={{ color: '#CFCFCF', marginTop: '2px' }}>{eff.deltaSummaryTr}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
