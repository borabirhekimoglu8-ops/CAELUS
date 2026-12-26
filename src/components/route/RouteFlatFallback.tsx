import React, { useEffect, useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import { useI18n } from '../../i18n';

interface RouteFlatFallbackProps {
  route: ComputedSeaRoute;
  onRetry: () => void;
  /** Told true while the drawing stands in for the chart, so the map's own controls can step aside. */
  onShown?: (shown: boolean) => void;
}

const VIEW_W = 1000;
const VIEW_H = 600;
const PAD = 60;

/** A port's name stands towards the middle of the drawing, so a long one never leaves it. */
const labelAt = ([x, y]: readonly [number, number]) =>
  x > VIEW_W / 2 ? { x: x - 14, y: y - 14, textAnchor: 'end' as const } : { x: x + 14, y: y - 14, textAnchor: 'start' as const };

/**
 * Shown in place of the 3D map when it cannot start (no graphics support, failed download).
 * Draws the route line on a plain surface so the route and the result panel stay usable.
 * It has no coastline or depth layer, and says so.
 */
export const RouteFlatFallback: React.FC<RouteFlatFallbackProps> = ({ route, onRetry, onShown }) => {
  const { tf } = useI18n();

  useEffect(() => {
    onShown?.(true);
    return () => onShown?.(false);
  }, [onShown]);

  const drawing = useMemo(() => {
    const coords = route.pathCoords.length > 1 ? route.pathCoords : [route.origin.breakwaterExit, route.destination.breakwaterExit];
    const midLat = coords.reduce((acc, c) => acc + c[1], 0) / coords.length;
    const kx = Math.cos((midLat * Math.PI) / 180);
    const xs = coords.map((c) => c[0] * kx);
    const ys = coords.map((c) => c[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const scale = Math.min((VIEW_W - PAD * 2) / Math.max(1e-6, maxX - minX), (VIEW_H - PAD * 2) / Math.max(1e-6, maxY - minY));
    const offX = (VIEW_W - (maxX - minX) * scale) / 2;
    const offY = (VIEW_H - (maxY - minY) * scale) / 2;
    const pts = coords.map((c) => [offX + (c[0] * kx - minX) * scale, VIEW_H - (offY + (c[1] - minY) * scale)] as const);
    return {
      line: pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
      start: pts[0],
      end: pts[pts.length - 1],
    };
  }, [route]);

  return (
    <div className="caelus-route-flat" data-testid="route-flat-fallback">
      <div className="caelus-route-flat-note" role="status">
        <strong>{tf('route-flat-title')}</strong>
        <span>{tf('route-flat-note')}</span>
        <button type="button" className="rm-word" data-testid="route-flat-retry" onClick={onRetry}>
          <RotateCcw size={14} />
          <span>{tf('route-flat-retry')}</span>
        </button>
      </div>
      <svg
        className="caelus-route-flat-svg"
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={tf('route-flat-aria', { from: route.origin.name, to: route.destination.name })}
      >
        <polyline points={drawing.line} fill="none" stroke="currentColor" strokeWidth={3} strokeLinejoin="round" />
        <circle cx={drawing.start[0]} cy={drawing.start[1]} r={8} className="caelus-route-flat-start" />
        <circle cx={drawing.end[0]} cy={drawing.end[1]} r={8} className="caelus-route-flat-end" />
        <text {...labelAt(drawing.start)} className="caelus-route-flat-label">
          {route.origin.name}
        </text>
        <text {...labelAt(drawing.end)} className="caelus-route-flat-label">
          {route.destination.name}
        </text>
      </svg>
    </div>
  );
};
