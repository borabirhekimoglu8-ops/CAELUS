/**
 * The waves along a route as a section: distance to the right, wave height up. The slider under it
 * reads one point, by pointer or by keyboard.
 */
import { pickLocaleText } from '../../i18n/activeLocale';
import { highestOn, type RoutePoint, type ShipRoute } from '../route/shipRoute';

const WIDTH = 320;
const HEIGHT = 64;
/** The section is never scaled to less than this, so a calm sea looks calm. */
const FULL_M = 4;

const STEPS = 96;

export const nearestPoint = (points: readonly RoutePoint[], nm: number) =>
  points.reduce((best, p, i) => (Math.abs(p.nm - nm) < Math.abs(points[best]!.nm - nm) ? i : best), 0);

/** Runs of points with a known height, so that a gap is drawn as a gap. */
export function knownRuns(points: readonly RoutePoint[]): Array<Array<RoutePoint & { waveM: number }>> {
  const runs: Array<Array<RoutePoint & { waveM: number }>> = [];
  let open = false;
  for (const p of points) {
    if (p.waveM === null) {
      open = false;
      continue;
    }
    if (!open) runs.push([]);
    open = true;
    runs.at(-1)!.push({ ...p, waveM: p.waveM });
  }
  return runs;
}

export function WaveProfile({ route, chosen, onChoose, format }: { route: ShipRoute; chosen: number | null; onChoose: (index: number) => void; format: (ms: number) => string }) {
  const total = route.distanceNm || 1;
  const top = Math.max(FULL_M, highestOn(route)?.waveM ?? 0);
  const x = (nm: number) => (nm / total) * WIDTH;
  const y = (m: number) => HEIGHT - (m / top) * (HEIGHT - 4);
  const point = chosen === null ? null : (route.points[Math.min(chosen, route.points.length - 1)] ?? null);
  const reading = point
    ? `${format(point.atMs)}, ${Math.round(point.nm)} ${pickLocaleText({ tr: 'mil sonra', en: 'nm ahead' })}: ${point.waveM === null ? pickLocaleText({ tr: 'dalga bilinmiyor', en: 'waves unknown' }) : `${point.waveM.toFixed(1)} m`}`
    : pickLocaleText({ tr: 'Bir nokta okumak için kaydırın.', en: 'Slide to read a point.' });

  return (
    <div data-testid="world-stage-route-waves">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block', width: '100%', height: HEIGHT }}>
        <line x1={0} x2={WIDTH} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} stroke="var(--sea-quiet)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        {knownRuns(route.points).map((run) => {
          const line = run.map((p) => `${x(p.nm).toFixed(1)},${y(p.waveM).toFixed(1)}`).join(' L');
          return (
            <g key={run[0]!.nm}>
              <path d={`M${x(run[0]!.nm).toFixed(1)},${HEIGHT} L${line} L${x(run.at(-1)!.nm).toFixed(1)},${HEIGHT} Z`} fill="var(--sea-live)" fillOpacity={0.22} />
              <path d={`M${line}`} fill="none" stroke="var(--sea-live)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
        {point && <line x1={x(point.nm)} x2={x(point.nm)} y1={0} y2={HEIGHT} stroke="var(--sea-text)" vectorEffect="non-scaling-stroke" />}
      </svg>
      <input
        type="range"
        data-testid="world-stage-route-point"
        aria-label={pickLocaleText({ tr: 'Yol üzerindeki nokta', en: 'Point on the way' })}
        aria-valuetext={reading}
        min={0}
        max={total}
        step={total / STEPS}
        value={point?.nm ?? 0}
        onChange={(e) => onChoose(nearestPoint(route.points, Number(e.currentTarget.value)))}
        style={{ width: '100%', margin: 0, accentColor: 'var(--sea-live)' }}
      />
      <span data-testid="world-stage-route-reading" style={{ fontVariantNumeric: 'tabular-nums' }}>{reading}</span>
    </div>
  );
}
