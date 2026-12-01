import React from 'react';
import { Play, Pause, AlertTriangle, RotateCcw } from 'lucide-react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';

interface BathymetryUkcProfileStripProps {
  route: ComputedSeaRoute;
  voyageProgress: number; // 0..1
  playing4d: boolean;
  onChangeProgress: (val: number) => void;
  onTogglePlay: () => void;
  onResetBentRoute?: () => void;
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
}) => {
  const samples = route.bathymetryProfile;
  const maxDepth = Math.max(25, ...samples.map((s) => s.seabedDepthMeters));
  const currentIdx = Math.min(
    samples.length - 1,
    Math.max(0, Math.round(voyageProgress * (samples.length - 1)))
  );
  const activeSample = samples[currentIdx] || samples[0];
  const elapsedHours = Number((route.estimatedHours * voyageProgress).toFixed(1));
  const hasCriticalShoal = samples.some((s) => s.shoalingRisk === 'critical');

  const W = 520;
  const H = 46;
  const yForDepth = (d: number) => 6 + Math.min(1, Math.max(0, d / maxDepth)) * (H - 10);

  const seabedPolygonPoints = [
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
        background: '#FFFFFF',
        border: `1px solid ${
          activeSample?.shoalingRisk === 'critical' ? '#B91C1C' : '#CBD5E1'
        }`,
        borderRadius: '8px',
        padding: '10px 14px',
        zIndex: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
        color: '#0F172A',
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
            aria-label={playing4d ? 'Sefer canlandırmasını duraklat' : '4B seferi oynat'}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '6px',
              border: '1px solid #1E3A8A',
              background: '#1E3A8A',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            {playing4d ? <Pause size={14} strokeWidth={2.2} /> : <Play size={14} strokeWidth={2.2} />}
          </button>

          <span className="caelus-mono-num" style={{ color: '#0F172A', fontWeight: 700 }}>
            T+{elapsedHours} sa / {route.estimatedHours} sa
          </span>
          <span className="caelus-mono-num" style={{ color: '#475569' }}>
            • {activeSample?.distanceNmFromOrigin ?? 0} / {route.totalDistanceNm} NM
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {hasCriticalShoal && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                color: '#991B1B',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                padding: '2px 8px',
                borderRadius: '4px',
                fontSize: '11px',
                fontWeight: 700,
              }}
            >
              <AlertTriangle size={12} color="#B91C1C" />
              Sığ Su Uyarısı
            </span>
          )}

          <span className="caelus-mono-num" style={{ color: '#334155' }}>
            Deniz Tabanı: <strong style={{ color: '#0F172A' }}>{activeSample?.seabedDepthMeters ?? '—'} m</strong> • Net UKC:{' '}
            <strong
              style={{
                color: activeSample?.shoalingRisk === 'critical' ? '#B91C1C' : '#1E3A8A',
              }}
            >
              {activeSample?.netUkcMeters ?? '—'} m
            </strong>
          </span>

          {route.viaPoints.length > 0 && onResetBentRoute && (
            <button
              type="button"
              onClick={onResetBentRoute}
              title="Bükülmüş rotayı sıfırla"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: '#F8FAFC',
                border: '1px solid #CBD5E1',
                color: '#0F172A',
                borderRadius: '6px',
                padding: '4px 8px',
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={11} />
              <span>Rotayı Sıfırla ({route.viaPoints.length})</span>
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
            background: '#F1F5F9',
            border: '1px solid #E2E8F0',
            display: 'block',
          }}
        >
          <line x1={0} y1={5} x2={W} y2={5} stroke="#1E3A8A" strokeWidth="1.2" />
          <line
            x1={0}
            y1={keelY}
            x2={W}
            y2={keelY}
            stroke="#B91C1C"
            strokeWidth="1.2"
            strokeDasharray="4 3"
          />
          <polygon points={seabedPolygonPoints} fill="rgba(30, 58, 138, 0.14)" />
          <polyline points={seabedLinePoints} fill="none" stroke="#334155" strokeWidth="1.5" />
          <line x1={cursorX} y1={0} x2={cursorX} y2={H} stroke="#1E3A8A" strokeWidth="2" />
          <circle cx={cursorX} cy={keelY} r={3.5} fill="#1E3A8A" stroke="#FFFFFF" strokeWidth="1.2" />
        </svg>

        <input
          type="range"
          aria-label="4B Sefer Zaman Kaydırıcısı"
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
