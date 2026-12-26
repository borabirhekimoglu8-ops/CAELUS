import React, { useMemo, useState } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import { useI18n } from '../../i18n';
import { unknownWord, yourFigureMark } from '../../domain/ports/portLimits';
import { summarizeRoute } from './routeSummary';

interface RouteResultPanelProps {
  route: ComputedSeaRoute;
  /** Water margin and shoal warnings depend on the ship's draft, so they wait for a selected ship. */
  vesselSelected: boolean;
  /** A selected ship whose record has no draft: margin and warnings would rest on a guessed draft, so they wait for it. */
  draftKnown?: boolean;
  onJumpToProgress: (ratio: number) => void;
  /** Opens Kâhin on the sea ("Planımı ne bozar?") off the arrival port at arrival-time light and waves. */
  onOpenKahin?: () => void;
}

interface RowProps {
  testId: string;
  label: string;
  value: React.ReactNode;
  why: string;
  tone?: 'normal' | 'warn' | 'muted';
}

/** One result line; opening it shows the plain-language reason behind the figure ("Neden?"). */
const ResultRow: React.FC<RowProps> = ({ testId, label, value, why, tone = 'normal' }) => (
  <details className="caelus-route-result-row" data-testid={testId}>
    <summary>
      <span className="caelus-route-result-label">{label}</span>
      <span className={`caelus-route-result-value tone-${tone}`}>{value}</span>
    </summary>
    <p className="caelus-route-result-why">{why}</p>
  </details>
);

/**
 * Route screen's fixed result panel: the five answers a planner looks for first, each with its reason.
 * Hidden while a drawer, the bridge inspector or zen mode takes the right side.
 */
export const RouteResultPanel: React.FC<RouteResultPanelProps> = ({ route, vesselSelected, draftKnown = true, onJumpToProgress, onOpenKahin }) => {
  const { locale, tf } = useI18n();
  const [open, setOpen] = useState(true);
  const summary = useMemo(() => summarizeRoute(route), [route]);
  const nf = (n: number, digits = 1) =>
    n.toLocaleString(locale === 'tr' ? 'tr-TR' : locale === 'el' ? 'el-GR' : locale === 'fr' ? 'fr-FR' : 'en-GB', {
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
    });

  const margin = summary.lowestMargin;
  const ukcReliable = vesselSelected && draftKnown;
  const depthKnown = margin !== null;
  const needText = ukcReliable ? unknownWord() : vesselSelected ? tf('route-panel-need-draft') : tf('route-panel-need-vessel');
  const hasWarnings = summary.criticalZones + summary.cautionZones > 0;

  return (
    <aside className="caelus-route-result-panel no-print" data-testid="route-result-panel" aria-label={tf('route-panel-title')}>
      <button
        type="button"
        className="caelus-route-result-head"
        data-testid="route-result-panel-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{tf('route-panel-title')}</span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && (
        <div className="caelus-route-result-body">
          <ResultRow
            testId="route-result-distance"
            label={tf('route-panel-distance')}
            value={tf('route-panel-distance-value', { nm: nf(summary.distanceNm, 0) })}
            why={tf('route-panel-distance-why', { direct: nf(summary.directNm, 0) })}
          />
          <ResultRow
            testId="route-result-duration"
            label={tf('route-panel-duration')}
            value={tf('route-panel-duration-value', { hours: nf(summary.estimatedHours, 1) })}
            why={tf('route-panel-duration-why')}
          />
          <ResultRow
            testId="route-result-straits"
            label={tf('route-panel-straits')}
            value={summary.straits.length > 0 ? String(summary.straits.length) : tf('route-panel-straits-none')}
            why={
              summary.straits.length > 0
                ? tf('route-panel-straits-why', { names: summary.straits.join(', ') })
                : tf('route-panel-straits-why-none')
            }
          />
          <ResultRow
            testId="route-result-margin"
            label={tf('route-panel-margin')}
            tone={!ukcReliable || !margin ? 'muted' : margin.meters < 1.3 ? 'warn' : 'normal'}
            value={
              !ukcReliable || !margin
                ? needText
                : tf('route-panel-margin-value', { m: nf(margin.meters, 1), nm: nf(margin.distanceNm, 0) }) + yourFigureMark(route.origin, route.destination)
            }
            why={tf('route-panel-margin-why')}
          />
          {ukcReliable && margin && (
            <button
              type="button"
              className="caelus-route-result-jump"
              data-testid="route-result-margin-jump"
              onClick={() => onJumpToProgress(margin.progressRatio)}
            >
              {tf('route-panel-margin-jump')}
            </button>
          )}
          <ResultRow
            testId="route-result-warnings"
            label={tf('route-panel-warnings')}
            tone={!ukcReliable || !depthKnown ? 'muted' : summary.criticalZones > 0 ? 'warn' : 'normal'}
            value={
              !ukcReliable || !depthKnown
                ? needText
                : hasWarnings
                  ? tf('route-panel-warnings-value', {
                      critical: String(summary.criticalZones),
                      caution: String(summary.cautionZones),
                    })
                  : tf('route-panel-warnings-none')
            }
            why={tf('route-panel-warnings-why')}
          />
          {onOpenKahin && (
            <button
              type="button"
              className="caelus-route-result-kahin"
              data-testid="route-open-kahin-btn"
              onClick={onOpenKahin}
            >
              {tf('caelus-kahin-trigger')}
            </button>
          )}
        </div>
      )}
    </aside>
  );
};
