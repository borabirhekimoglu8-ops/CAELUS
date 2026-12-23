import React from 'react';
import { ShieldCheck, AlertTriangle, Gauge, Fuel, Network } from 'lucide-react';
import type {
  QuadCoreEvaluationBundle,
  QuadCoreEvaluationInput,
} from '../core/deterministicQuadEngine';
import { isOptimizationUnconfigured } from '../core/deterministicQuadEngine';
import { useI18n } from '../i18n';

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
  const { locale, intlLocale, t } = useI18n();
  const { safety, optimization, impactGraph } = evalBundle;
  // Gemi ya da hız/kapasite/yakıt kaydı yoksa kartlarda 0 kn, Infinity dk veya NaN € yerine boş durum göster.
  const optimizationMissing = isOptimizationUnconfigured(optimization);
  const optimizationEmptyText =
    optimization.solverStatus === 'PENDING'
      ? t('ui.optPendingEmpty')
      : optimization.solverStatus === 'UNCONFIGURED_NO_VESSEL' ? t('ui.optNoVesselEmpty') : t('ui.optNoSpeedEmpty');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* 1. Emniyet ve Kural Doğrulaması */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: `1px solid ${safety.overallSafe ? 'rgba(56, 189, 248, 0.25)' : 'rgba(248, 113, 113, 0.55)'}`,
          borderRadius: '11px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#F1F5F9', fontWeight: 700, fontSize: '13px' }}>
            {safety.overallSafe ? (
              <ShieldCheck size={16} color="#34D399" />
            ) : (
              <AlertTriangle size={16} color="#F87171" />
            )}
            <span>{t('ui.safetyRuleVerifTitle')}</span>
          </div>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 700,
              padding: '3px 9px',
              borderRadius: '999px',
              background: safety.overallSafe ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.22)',
              color: safety.overallSafe ? '#34D399' : '#FCA5A5',
            }}
          >
            {safety.verdictBadgeTr}
          </span>
        </div>

        <p style={{ fontSize: '12px', color: '#CBD5E1', margin: '0 0 10px 0', lineHeight: 1.5 }}>
          {safety.executiveSummaryTr}
        </p>

        {safety.z3Verdict && (
          <div
            data-testid="route-z3-verdict-badge"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              fontSize: '12px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              padding: '5px 8px',
              marginBottom: '8px',
              background: 'rgba(11, 20, 38, 0.9)',
              border: `1px solid ${safety.z3Verdict === 'SAT' ? 'rgba(52, 211, 153, 0.35)' : 'rgba(248, 113, 113, 0.45)'}`,
              color: safety.z3Verdict === 'SAT' ? '#34D399' : '#FCA5A5',
            }}
          >
            <span>
              {`Z3 ${safety.z3SolverVersion ? safety.z3SolverVersion.split(' ')[0] : 'SMT'} · ${safety.z3Verdict}`}
            </span>
            {safety.z3Smt2Sha256 && (
              <span style={{ color: '#94A3B8' }}>{`sha256:${safety.z3Smt2Sha256.slice(0, 12)}`}</span>
            )}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {safety.clauses.map((cl) => (
            <div
              key={cl.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '12px',
                padding: '6px 9px',
                borderRadius: '7px',
                background: 'rgba(11, 20, 38, 0.84)',
                borderLeft: `3px solid ${cl.passed ? '#38BDF8' : '#F87171'}`,
              }}
            >
              <div>
                <div style={{ color: '#F1F5F9', fontWeight: 600 }}>{cl.titleTr}</div>
                <div style={{ color: '#94A3B8', fontSize: '12px' }}>{cl.thresholdTextTr}</div>
              </div>
              <span style={{ color: cl.passed ? '#34D399' : '#FCA5A5', fontWeight: 600 }}>
                {cl.measuredTextTr}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Hız, Sefer Sayısı ve Maliyet Optimizasyonu */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '11px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#F1F5F9', fontWeight: 700, fontSize: '13px' }}>
            <Gauge size={16} color="#38BDF8" />
            <span>{t('ui.speedVoyageOptTitle')}</span>
          </div>
          <span style={{ fontSize: '12px', color: optimizationMissing ? '#94A3B8' : '#38BDF8' }}>
            {optimizationMissing ? t('ui.optDataMissingStatus') : optimization.solverStatus}
          </span>
        </div>

        {optimizationMissing && (
          <div
            data-testid="speed-opt-empty-state"
            style={{
              background: 'rgba(11, 20, 38, 0.84)',
              border: '1px solid var(--caelus-border-subtle)',
              padding: '10px',
              borderRadius: '8px',
              fontSize: '12px',
              color: '#CBD5E1',
              lineHeight: 1.5,
              marginBottom: '12px',
            }}
          >
            {optimizationEmptyText}
          </div>
        )}

        {!optimizationMissing && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{t('ui.recommendedSpeedDur')}</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#F1F5F9' }}>
              {optimization.recommendedSpeedKnots} {t('ui.unitKnBullet')} {optimization.oneWayDurationMinutes} {t('ui.unitDk')}
            </div>
          </div>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{t('ui.dailySailingFreq')}</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#F1F5F9' }}>
              {optimization.recommendedDailyRoundTrips} {t('ui.roundTripLabel')}
            </div>
          </div>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{t('ui.dailyNetContrib')}</div>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: optimization.dailyNetOperatingMarginEur >= 0 ? '#34D399' : '#FCA5A5',
              }}
            >
              {optimization.dailyNetOperatingMarginEur.toLocaleString(intlLocale)} €
            </div>
          </div>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '9px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{t('ui.breakevenLoad')}</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#F1F5F9' }}>
              %{optimization.breakevenLoadFactorPct} ({optimization.breakevenPassengersPerLeg} {t('ui.paxCloseParen')}
            </div>
          </div>
        </div>
        )}

        {/* Karşı-Olgusal Sürgüler */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', fontSize: '12px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#CBD5E1' }}>
              <span>{t('ui.avgOneWayFare')}</span>
              <strong style={{ color: '#F1F5F9' }}>{avgTicketFareEur} €</strong>
            </div>
            <input
              type="range"
              min={20}
              max={85}
              step={1}
              value={avgTicketFareEur}
              onChange={(e) => onChangeFare(Number(e.target.value))}
              style={{ accentColor: '#38BDF8' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#CBD5E1' }}>
              <span>{t('ui.expectedLoadFactor')}</span>
              <strong style={{ color: '#F1F5F9' }}>%{expectedLoadFactorPct}</strong>
            </div>
            <input
              type="range"
              min={25}
              max={95}
              step={1}
              value={expectedLoadFactorPct}
              onChange={(e) => onChangeLoadFactor(Number(e.target.value))}
              style={{ accentColor: '#38BDF8' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#CBD5E1' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Fuel size={12} color="#38BDF8" /> {t('ui.mgoPricePerTon')}
              </span>
              <strong style={{ color: '#F1F5F9' }}>{fuelPriceEurPerTon} {t('ui.eurPerTon')}</strong>
            </div>
            <input
              type="range"
              min={600}
              max={1250}
              step={10}
              value={fuelPriceEurPerTon}
              onChange={(e) => onChangeFuelPrice(Number(e.target.value))}
              style={{ accentColor: '#38BDF8' }}
            />
          </label>
        </div>
      </div>

      {/* 3. Etki ve Paydaş Ağı Senaryoları */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '11px',
          padding: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#F1F5F9', fontWeight: 700, fontSize: '13px', marginBottom: '10px' }}>
          <Network size={15} color="#38BDF8" />
          <span>{t('ui.impactGraphStressTitle')}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '10px' }}>
          {[
            { id: 'nominal' as const, label: locale === 'tr' ? 'Standart Sezon' : 'Standard Season' },
            { id: 'meltem_surge' as const, label: locale === 'tr' ? 'Sert Meltem (+2 Bft)' : 'Strong Meltemi (+2 Bft)' },
            { id: 'bunker_spike' as const, label: locale === 'tr' ? 'Yakıt Şoku (+%15)' : 'Bunker Shock (+15%)' },
            { id: 'border_queue' as const, label: locale === 'tr' ? 'Gümrük Yoğunluğu' : 'Customs Congestion' },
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
                    ? '1px solid rgba(56, 189, 248, 0.45)'
                    : '1px solid var(--caelus-border-subtle)',
                background: shockScenario === sc.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.78)',
                color: shockScenario === sc.id ? '#F8FAFC' : '#CBD5E1',
                fontSize: '12px',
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
                background: 'rgba(11, 20, 38, 0.84)',
                padding: '8px 10px',
                borderRadius: '8px',
                fontSize: '12px',
                borderLeft: `3px solid ${eff.severity === 'high' ? '#F87171' : '#38BDF8'}`,
              }}
            >
              <div style={{ color: '#F1F5F9', fontWeight: 600 }}>
                {eff.nodeNameTr} <span style={{ color: '#94A3B8', fontWeight: 400 }}>• {eff.categoryTr}</span>
              </div>
              <div style={{ color: '#CBD5E1', marginTop: '2px' }}>{eff.deltaSummaryTr}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
