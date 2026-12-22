/** Wave height off the port over the forecast hours, with the value under the pointer. */
import React, { useState } from 'react';
import { curvePoints } from './portFacts';
import type { PortSea } from './portLive';

const W = 720;
const H = 120;

export interface SeaCurveProps {
  readonly sea: PortSea;
  readonly label: string;
  readonly clock: (iso: string | null) => string;
  readonly say: (waveM: number | null, windKn: number | null) => string;
}

export function SeaCurve({ sea, label, clock, say }: SeaCurveProps) {
  const [at, setAt] = useState<number | null>(null);
  const values = sea.hours.map((h) => h.waveM);
  const pieces = curvePoints(values, W, H);
  const points = pieces.flat();
  if (points.length < 2) return null;
  const peak = points.reduce((a, b) => (b.y < a.y ? b : a));
  const shown = points.find((p) => p.i === at) ?? peak;
  const hour = sea.hours[shown.i]!;
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * (sea.hours.length - 1));
    setAt(values[i] == null ? null : i);
  };
  return (
    <figure className="port-curve" data-testid="port-sea-curve">
      <figcaption>
        <strong>{say(hour.waveM, hour.windKn)}</strong>
        <span>{clock(hour.timeUtc)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {pieces.map((piece) => {
          const line = piece.map((p, k) => `${k ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
          return (
            <g key={piece[0]!.i}>
              <path className="port-curve-sea" d={`${line}L${piece[piece.length - 1]!.x.toFixed(1)} ${H}L${piece[0]!.x.toFixed(1)} ${H}Z`} />
              <path className="port-curve-line" d={line} />
            </g>
          );
        })}
        <line className="port-curve-mark" x1={shown.x} x2={shown.x} y1={shown.y} y2={H} />
      </svg>
      <div className="port-curve-ends">
        <span>{clock(sea.hours[0]!.timeUtc)}</span>
        <span>{clock(sea.hours[sea.hours.length - 1]!.timeUtc)}</span>
      </div>
    </figure>
  );
}
