import React from 'react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { metresOrUnknown, yourFigureMark } from '../domain/ports/portLimits';
import { useI18n } from '../i18n';
import { routeMapCopy } from './route/routeMapCopy';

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
 * Haritanın altında boydan boya durur.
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
  const { t, tf } = useI18n();
  const copy = routeMapCopy();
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
    <div data-testid="voyage-4d-ukc-strip" className="rm-strip no-print" data-critical={activeIsCritical || undefined}>
      <div className="rm-strip-line">
        <button type="button" className="rm-word" data-testid="voyage-4d-play-btn" aria-pressed={playing4d} onClick={onTogglePlay}>
          {playing4d ? copy.pause : copy.play}
        </button>
        <span>
          {t('ui.prefixTPlus')}{elapsedHours} {t('ui.unitHoursSlash')} {route.estimatedHours} {t('ui.unitHours')}
        </span>
        <span>
          {activeSample?.distanceNmFromOrigin ?? Number((route.totalDistanceNm * voyageProgress).toFixed(1))} / {route.totalDistanceNm} {t('ui.unitNm')}
        </span>
        <span className="rm-strip-depth">
          {t('ui.seabedLabel')} <strong>{metresOrUnknown(activeSample?.seabedDepthMeters, t('ui.unitMeter'))}</strong>
          {activeSample?.estimated ? (
            <span data-testid="bathymetry-estimated-mark">{` (${copy.depthEstimated})`}</span>
          ) : null}
          {yourFigureMark(route.origin, route.destination)} {t('ui.netUkcBullet')}{' '}
          {ukcReliable ? (
            <strong className={activeIsCritical ? 'rm-late' : undefined}>
              {metresOrUnknown(activeSample?.netUkcMeters, t('ui.unitMeter'))}
            </strong>
          ) : vesselSelected ? (
            <span data-testid="ukc-needs-draft">{tf('route-panel-need-draft')}</span>
          ) : (
            <span data-testid="ukc-needs-vessel">{tf('route-panel-need-vessel')}</span>
          )}
        </span>
        {hasCriticalShoal && worstShoal && (
          <button
            type="button"
            className="rm-word rm-late"
            data-testid="route-shoal-warning"
            onClick={() => onChangeProgress(worstShoalIdx / Math.max(1, samples.length - 1))}
            title={tf('route-shoal-jump')}
          >
            {tf('route-shoal-where', {
              nm: String(worstShoal.distanceNmFromOrigin),
              ukc: worstShoal.netUkcMeters.toFixed(1),
            })}
          </button>
        )}
        {route.viaPoints.length > 0 && onResetBentRoute && (
          <button type="button" className="rm-word" onClick={onResetBentRoute} title={t('ui.resetBentRouteTitle')}>
            {t('ui.resetRouteOpenParen')}{route.viaPoints.length})
          </button>
        )}
      </div>

      {/* The seabed under the whole route; drawing a finger along it moves the ship. */}
      <div className="rm-strip-sea">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <line className="rm-surface" x1={0} y1={5} x2={W} y2={5} />
          <polygon className="rm-seabed" points={seabedPolygonPoints} />
          <polyline className="rm-seabed-line" points={seabedLinePoints} />
          {ukcReliable && activeSample && (
            <line className="rm-keel" x1={0} y1={keelY} x2={W} y2={keelY} />
          )}
          <line className="rm-now" x1={cursorX} y1={0} x2={cursorX} y2={H} />
        </svg>
        <input
          type="range"
          aria-label={t('ui.voyageSliderAria')}
          min={0}
          max={1000}
          step={5}
          value={Math.round(voyageProgress * 1000)}
          onChange={(e) => onChangeProgress(Number(e.target.value) / 1000)}
        />
      </div>
    </div>
  );
};
