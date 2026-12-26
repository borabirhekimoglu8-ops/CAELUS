import React from 'react';
import { Play, Pause, AlertTriangle, RotateCcw } from 'lucide-react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { metresOrUnknown, yourFigureMark } from '../domain/ports/portLimits';
import { useI18n } from '../i18n';

interface BathymetryUkcProfileStripProps {
  route: ComputedSeaRoute;
  voyageProgress: number; // 0..1
  playing4d: boolean;
  onChangeProgress: (val: number) => void;
  onTogglePlay: () => void;
  onResetBentRoute?: () => void;
  /**
   * Gemi seçili değilken rota motoru varsayılan bir su çekimiyle hesap yapar; bu
   * varsayılan gemiye göre sığ su uyarısı ve UKC değeri gösterilmez.
   */
  vesselSelected?: boolean;
  /**
   * Seçili geminin kaydında su çekimi yoksa hesap yine varsayılan değerle yapılır;
   * bu durumda da uyarı ve UKC gösterilmez, "su çekimi eksik" yazılır.
   */
  draftKnown?: boolean;
}

/**
 * 4B Sefer Zaman Kaydırıcısı + Deniz Tabanı Batimetri ve Karina Altı Emniyet (UKC) Kesiti.
 * WCAG AA (>= 4.5:1) kontrast ve Swiss kurumsal açık tema ile tasarlanmıştır.
 */
export const BathymetryUkcProfileStrip: React.FC<BathymetryUkcProfileStripProps> = ({
  route,
  voyageProgress,
  playing4d,
  onChangeProgress,
  onTogglePlay,
  onResetBentRoute,
  vesselSelected = true,
  draftKnown = true,
}) => {
  const { locale, t, tf } = useI18n();
  const samples = route.bathymetryProfile;
  const maxDepth = Math.max(25, ...samples.map((s) => s.seabedDepthMeters));
  const currentIdx = Math.min(
    samples.length - 1,
    Math.max(0, Math.round(voyageProgress * (samples.length - 1)))
  );
  const activeSample = samples[currentIdx] || samples[0];
  const elapsedHours = Number((route.estimatedHours * voyageProgress).toFixed(1));
  // UKC yalnızca gerçek bir gemi ve bilinen su çekimiyle anlamlıdır
  const ukcReliable = vesselSelected && draftKnown;
  const hasCriticalShoal = ukcReliable && samples.some((s) => s.shoalingRisk === 'critical');
  const activeIsCritical = ukcReliable && activeSample?.shoalingRisk === 'critical';
  // Uyarı nerede olduğunu söylemeli: rotadaki en düşük UKC'li kritik nokta (tıklayınca kaydırıcı oraya gider)
  const worstShoalIdx = samples.reduce<number>((best, s, idx) => {
    if (s.shoalingRisk !== 'critical') return best;
    if (best < 0) return idx;
    return s.netUkcMeters < samples[best].netUkcMeters ? idx : best;
  }, -1);
  const worstShoal = worstShoalIdx >= 0 ? samples[worstShoalIdx] : undefined;

  const W = 520;
  const H = 46;
  const yForDepth = (d: number) => 6 + Math.min(1, Math.max(0, d / maxDepth)) * (H - 10);

  const seabedPolygonPoints = samples.length === 0 ? '' : [
    `0,${H}`,
    ...samples.map((s, idx) => {
      const x = ((idx / Math.max(1, samples.length - 1)) * W).toFixed(1);
      const y = yForDepth(s.seabedDepthMeters).toFixed(1);
      return `${x},${y}`;
    }),
    `${W},${H}`,
  ].join(' ');

  const seabedLinePoints = samples
    .map((s, idx) => {
      const x = ((idx / Math.max(1, samples.length - 1)) * W).toFixed(1);
      const y = yForDepth(s.seabedDepthMeters).toFixed(1);
      return `${x},${y}`;
    })
    .join(' ');

  const keelY = yForDepth(activeSample?.dynamicDraftWithSquatMeters ?? 5.0);
  const cursorX = Number((voyageProgress * W).toFixed(1));

  return (
    <div
      data-testid="voyage-4d-ukc-strip"
      className="no-print"
      style={{
        position: 'absolute',
        bottom: '14px',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(860px, calc(100% - 210px))',
        background: 'rgba(15, 25, 45, 0.84)',
        backdropFilter: 'blur(12px)',
        border: `1px solid ${
          activeIsCritical ? '#F87171' : 'rgba(148, 179, 214, 0.18)'
        }`,
        borderRadius: '6px',
        padding: '10px 14px',
        zIndex: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        color: '#F1F5F9',
      }}
    >
      {/* Üst Satır: 4B Sefer Zaman Kontrolleri ve Anlık UKC Okuması */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          fontSize: '12px',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            data-testid="voyage-4d-play-btn"
            onClick={onTogglePlay}
            aria-label={
              playing4d
                ? locale === 'tr'
                  ? 'Sefer canlandırmasını duraklat'
                  : 'Pause voyage animation'
                : locale === 'tr'
                  ? '4B seferi oynat'
                  : 'Play 4D voyage'
            }
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '6px',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              background: 'var(--caelus-accent-btn-gradient)',
              color: '#F8FAFC',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            {playing4d ? <Pause size={14} strokeWidth={2.2} /> : <Play size={14} strokeWidth={2.2} />}
          </button>

          <span className="caelus-mono-num" style={{ color: '#F1F5F9', fontWeight: 700 }}>
            {t('ui.prefixTPlus')}{elapsedHours} {t('ui.unitHoursSlash')} {route.estimatedHours} {t('ui.unitHours')}
          </span>
          <span className="caelus-mono-num" style={{ color: '#94A3B8' }}>
            • {activeSample?.distanceNmFromOrigin ?? Number((route.totalDistanceNm * voyageProgress).toFixed(1))} / {route.totalDistanceNm} {t('ui.unitNm')}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {hasCriticalShoal && worstShoal && (
            <button
              type="button"
              data-testid="route-shoal-warning"
              onClick={() => onChangeProgress(worstShoalIdx / Math.max(1, samples.length - 1))}
              title={tf('route-shoal-jump')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                color: '#FCA5A5',
                background: 'rgba(239, 68, 68, 0.16)',
                border: '1px solid rgba(248, 113, 113, 0.45)',
                padding: '2px 8px',
                borderRadius: '4px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <AlertTriangle size={12} color="#F87171" />
              {tf('route-shoal-where', {
                nm: String(worstShoal.distanceNmFromOrigin),
                ukc: worstShoal.netUkcMeters.toFixed(1),
              })}
            </button>
          )}

          <span className="caelus-mono-num" style={{ color: '#CBD5E1' }}>
            {t('ui.seabedLabel')} <strong style={{ color: '#F1F5F9' }}>{metresOrUnknown(activeSample?.seabedDepthMeters, t('ui.unitMeter'))}</strong>{yourFigureMark(route.origin, route.destination)} {t('ui.netUkcBullet')}{' '}
            {ukcReliable ? (
              <strong
                style={{
                  color: activeIsCritical ? '#F87171' : '#38BDF8',
                }}
              >
                {metresOrUnknown(activeSample?.netUkcMeters, t('ui.unitMeter'))}
              </strong>
            ) : vesselSelected ? (
              <span data-testid="ukc-needs-draft" style={{ color: '#94A3B8' }}>
                {tf('route-panel-need-draft')}
              </span>
            ) : (
              <span data-testid="ukc-needs-vessel" style={{ color: '#94A3B8' }}>
                {tf('route-panel-need-vessel')}
              </span>
            )}
          </span>

          {route.viaPoints.length > 0 && onResetBentRoute && (
            <button
              type="button"
              onClick={onResetBentRoute}
              title={t('ui.resetBentRouteTitle')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid var(--caelus-border-strong)',
                color: '#F1F5F9',
                borderRadius: '6px',
                padding: '4px 8px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={11} />
              <span>{t('ui.resetRouteOpenParen')}{route.viaPoints.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Alt Satır: Etkileşimli Deniz Tabanı Batimetri Kesiti ve 4B Kaydırıcı */}
      <div style={{ position: 'relative', height: `${H}px`, width: '100%' }}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          style={{
            width: '100%',
            height: '100%',
            borderRadius: '6px',
            background: '#091121',
            border: '1px solid rgba(148, 179, 214, 0.16)',
            display: 'block',
          }}
        >
          <line x1={0} y1={5} x2={W} y2={5} stroke="#38BDF8" strokeWidth="1.2" />
          {ukcReliable && activeSample && (
            <line
              x1={0}
              y1={keelY}
              x2={W}
              y2={keelY}
              stroke="#F87171"
              strokeWidth="1.2"
              strokeDasharray="4 3"
            />
          )}
          <polygon points={seabedPolygonPoints} fill="rgba(56, 189, 248, 0.18)" />
          <polyline points={seabedLinePoints} fill="none" stroke="#94A3B8" strokeWidth="1.5" />
          <line x1={cursorX} y1={0} x2={cursorX} y2={H} stroke="#38BDF8" strokeWidth="2" />
          {ukcReliable && activeSample && (
            <circle cx={cursorX} cy={keelY} r={3.5} fill="#38BDF8" stroke="#070D19" strokeWidth="1.2" />
          )}
        </svg>

        <input
          type="range"
          aria-label={t('ui.voyageSliderAria')}
          min={0}
          max={1000}
          step={5}
          value={Math.round(voyageProgress * 1000)}
          onChange={(e) => onChangeProgress(Number(e.target.value) / 1000)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: 0,
            cursor: 'ew-resize',
            margin: 0,
          }}
        />
      </div>
    </div>
  );
};
