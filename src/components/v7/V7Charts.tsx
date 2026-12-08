/**
 * CAELUS Core v7 — Pure SVG Live Telemetry Visualizers (Zero Extra WebGL Contexts)
 *
 * Strictly bound to real `caelus_daemon` responses:
 *  - `ContinualRmseChart`: plots real pre-update fuel error & rolling RMSE from `/api/v1/core/v7/learn`
 *  - `HjiTrajectoryChart`: plots real local tangent-plane shielded trajectory & shoals from `/api/v1/core/v7/shield`
 */
import React from 'react';
import type {
  AdversarialTargetVessel,
  ContinualStepReport,
  ShieldStepTrace,
  ShoalHazardZone,
} from '../../services/v7LivingMindClient';

interface ContinualRmseChartProps {
  steps: ContinualStepReport[];
  title: string;
  emptyLabel: string;
  axisStepLabel: string;
  axisErrLabel: string;
}

export const ContinualRmseChart: React.FC<ContinualRmseChartProps> = ({
  steps,
  title,
  emptyLabel,
  axisStepLabel,
  axisErrLabel,
}) => {
  if (!steps.length) {
    return (
      <div
        data-testid="v7-rmse-chart-empty"
        style={{
          border: '1px solid #262626',
          background: '#05070A',
          padding: '20px',
          color: '#94A3B8',
          fontSize: '12px',
          textAlign: 'center',
        }}
      >
        {emptyLabel}
      </div>
    );
  }

  const W = 680;
  const H = 200;
  const padL = 52;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const absErrs = steps.map((s) => Math.abs(s.pre_update_fuel_error_mt));
  const recentRmses = steps.map((s) => s.recent_20_rmse);
  const maxY = Math.max(0.25, ...absErrs, ...recentRmses) * 1.1;
  const n = steps.length;

  const xAt = (i: number) => padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const yAt = (v: number) => padT + plotH - (Math.min(maxY, Math.max(0, v)) / maxY) * plotH;

  const errPath = absErrs
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`)
    .join(' ');
  const rmsePath = recentRmses
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`)
    .join(' ');

  return (
    <div
      data-testid="v7-rmse-chart"
      style={{
        border: '1px solid #262626',
        background: '#05070A',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div
        className="caelus-telemetry-num"
        style={{
          fontSize: '11px',
          fontWeight: 700,
          letterSpacing: '0.08em',
          color: '#E2E8F0',
          textTransform: 'uppercase',
        }}
      >
        {title}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height="200"
        role="img"
        aria-label={title}
        style={{ display: 'block', background: '#000000', border: '1px solid #1E293B' }}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          const val = (maxY * frac).toFixed(2);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#1E293B" strokeWidth="1" />
              <text x={padL - 6} y={y + 4} fill="#94A3B8" fontSize="10" textAnchor="end" fontFamily="monospace">
                {val}
              </text>
            </g>
          );
        })}
        <path d={errPath} fill="none" stroke="#38BDF8" strokeWidth="1.5" opacity="0.7" />
        <path d={rmsePath} fill="none" stroke="#10B981" strokeWidth="2.4" />
        <text x={padL + plotW / 2} y={H - 8} fill="#94A3B8" fontSize="10" textAnchor="middle" fontFamily="monospace">
          {`${axisStepLabel} (1..${n})`}
        </text>
        <text
          x={14}
          y={padT + plotH / 2}
          fill="#94A3B8"
          fontSize="10"
          textAnchor="middle"
          fontFamily="monospace"
          transform={`rotate(-90 14 ${padT + plotH / 2})`}
        >
          {axisErrLabel}
        </text>
      </svg>
    </div>
  );
};

interface HjiTrajectoryChartProps {
  trajectory: ShieldStepTrace[];
  shoals: ShoalHazardZone[];
  targets: AdversarialTargetVessel[];
  title: string;
  emptyLabel: string;
  legendEgo: string;
  legendIntervene: string;
  legendShoal: string;
  legendTarget: string;
}

export const HjiTrajectoryChart: React.FC<HjiTrajectoryChartProps> = ({
  trajectory,
  shoals,
  targets,
  title,
  emptyLabel,
  legendEgo,
  legendIntervene,
  legendShoal,
  legendTarget,
}) => {
  if (!trajectory.length) {
    return (
      <div
        data-testid="v7-hji-chart-empty"
        style={{
          border: '1px solid #262626',
          background: '#05070A',
          padding: '20px',
          color: '#94A3B8',
          fontSize: '12px',
          textAlign: 'center',
        }}
      >
        {emptyLabel}
      </div>
    );
  }

  const xs: number[] = trajectory.map((t) => t.ego_east_nm);
  const ys: number[] = trajectory.map((t) => t.ego_north_nm);
  for (const s of shoals) {
    xs.push(s.center_east_nm - s.radius_nm, s.center_east_nm + s.radius_nm);
    ys.push(s.center_north_nm - s.radius_nm, s.center_north_nm + s.radius_nm);
  }
  for (const tg of targets) {
    xs.push(tg.east_nm);
    ys.push(tg.north_nm);
  }

  const minX = Math.min(...xs) - 0.5;
  const maxX = Math.max(...xs) + 0.5;
  const minY = Math.min(...ys) - 0.5;
  const maxY = Math.max(...ys) + 0.5;
  const span = Math.max(1.5, maxX - minX, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const W = 520;
  const H = 260;
  const pad = 28;
  const scale = Math.min((W - pad * 2) / span, (H - pad * 2) / span);
  const sx = (e: number) => W / 2 + (e - cx) * scale;
  const sy = (n: number) => H / 2 - (n - cy) * scale;

  const egoPath = trajectory
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${sx(pt.ego_east_nm).toFixed(1)} ${sy(pt.ego_north_nm).toFixed(1)}`)
    .join(' ');

  return (
    <div
      data-testid="v7-hji-chart"
      style={{
        border: '1px solid #262626',
        background: '#05070A',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div
        className="caelus-telemetry-num"
        style={{
          fontSize: '11px',
          fontWeight: 700,
          letterSpacing: '0.08em',
          color: '#E2E8F0',
          textTransform: 'uppercase',
        }}
      >
        {title}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height="260"
        role="img"
        aria-label={title}
        style={{ display: 'block', background: '#000000', border: '1px solid #1E293B' }}
      >
        <line x1={pad} y1={H / 2} x2={W - pad} y2={H / 2} stroke="#172030" strokeWidth="1" />
        <line x1={W / 2} y1={pad} x2={W / 2} y2={H - pad} stroke="#172030" strokeWidth="1" />

        {shoals.map((s) => (
          <g key={s.id}>
            <circle
              cx={sx(s.center_east_nm)}
              cy={sy(s.center_north_nm)}
              r={Math.max(8, s.radius_nm * scale)}
              fill="rgba(239, 68, 68, 0.16)"
              stroke="#EF4444"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <text
              x={sx(s.center_east_nm)}
              y={sy(s.center_north_nm) + 3}
              fill="#FCA5A5"
              fontSize="9"
              textAnchor="middle"
              fontFamily="monospace"
            >
              {`${s.shallow_depth_m.toFixed(1)}m`}
            </text>
          </g>
        ))}

        {targets.map((tg) => (
          <g key={tg.mmsi}>
            <rect
              x={sx(tg.east_nm) - 5}
              y={sy(tg.north_nm) - 5}
              width="10"
              height="10"
              fill="#EF4444"
              stroke="#FFFFFF"
              strokeWidth="1"
            />
            <text
              x={sx(tg.east_nm) + 9}
              y={sy(tg.north_nm) + 3}
              fill="#FCA5A5"
              fontSize="9"
              fontFamily="monospace"
            >
              {`MMSI ${tg.mmsi}`}
            </text>
          </g>
        ))}

        <path d={egoPath} fill="none" stroke="#10B981" strokeWidth="2.4" />
        {trajectory.map((pt) =>
          pt.shield_intervened ? (
            <rect
              key={pt.step}
              x={sx(pt.ego_east_nm) - 3}
              y={sy(pt.ego_north_nm) - 3}
              width="6"
              height="6"
              fill="#F59E0B"
            />
          ) : null
        )}
        <rect
          x={sx(trajectory[0].ego_east_nm) - 4}
          y={sy(trajectory[0].ego_north_nm) - 4}
          width="8"
          height="8"
          fill="#38BDF8"
        />
      </svg>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '11px', color: '#CBD5E1' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '10px', height: '3px', background: '#10B981', display: 'inline-block' }} />
          <span>{legendEgo}</span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '8px', height: '8px', background: '#F59E0B', display: 'inline-block' }} />
          <span>{legendIntervene}</span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '8px', height: '8px', border: '1px dashed #EF4444', display: 'inline-block' }} />
          <span>{legendShoal}</span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '8px', height: '8px', background: '#EF4444', display: 'inline-block' }} />
          <span>{legendTarget}</span>
        </span>
      </div>
    </div>
  );
};
