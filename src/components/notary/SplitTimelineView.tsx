/**
 * Port-call Notary Split Timeline View (`6.3`).
 *
 * - Draws a single unified stroke (`notary-timeline-unified-line`) while owner & charterer clocks agree.
 * - Parts at the exact minute of disagreement (`partsAtUtc`, `notary-timeline-part-marker`).
 * - Renders the disagreement gap between the parted lines (`notary-timeline-disagreement-gap`) as
 *   the screen's SINGLE gold area (`#e2c68e`).
 * - Marks `no_data` stretches honestly as unrecorded gaps without guessing.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { NotaryRecord } from '../../domain/notary/schema';
import {
  buildSplitTimelineModel,
  formatPortWallTime,
  formatUtcOffsetLabel,
  inspectSplitMinute,
  type SplitPoint,
} from '../../domain/notary/splitTimeline';
import type { NotaryCopy } from './notaryCopy';

function formatHoursMinutes(minutes: number | null, unknownLabel: string): string {
  if (minutes === null) return unknownLabel;
  const sign = minutes < 0 ? '-' : '';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${h}h ${String(m).padStart(2, '0')}m`;
}

function pointsToSvgPath(
  pts: readonly SplitPoint[],
  xOf: (minOff: number) => number,
  yOf: (countedMin: number) => number,
): string {
  return pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${xOf(p.minuteOffset).toFixed(1)} ${yOf(p.countedMinutes).toFixed(1)}`)
    .join(' ');
}

export interface SplitTimelineViewProps {
  readonly record: Pick<NotaryRecord, 'events' | 'laytime'>;
  readonly copy: NotaryCopy;
}

export function SplitTimelineView({ record, copy }: SplitTimelineViewProps) {
  const model = useMemo(() => buildSplitTimelineModel(record), [record]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(760);
  const [scrubMin, setScrubMin] = useState<number>(0);

  useEffect(() => {
    setScrubMin(model.partsAtOffsetMin ?? Math.round(model.totalMinutes / 2));
  }, [model.partsAtOffsetMin, model.totalMinutes, model.fromUtc]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) setWidth(el.clientWidth);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (model.mode === 'empty' || !model.fromUtc || !model.toUtc) {
    return null;
  }

  const padL = width < 480 ? 12 : 18;
  const padR = width < 480 ? 12 : 18;
  const chartTop = 34;
  const chartBottom = 214;
  const eventsTop = 236;
  const svgHeight = model.eventMarkers.length > 0 ? 292 : 246;
  const plotW = Math.max(120, width - padL - padR);
  const plotH = chartBottom - chartTop;

  const xOf = (minOff: number) => padL + (Math.max(0, Math.min(model.totalMinutes, minOff)) / model.totalMinutes) * plotW;
  const yOf = (countedMin: number) => chartBottom - (Math.max(0, countedMin) / model.maxCountedMinutes) * plotH;

  const unifiedPath = pointsToSvgPath(model.unifiedPoints, xOf, yOf);
  const ownerPath = pointsToSvgPath(model.ownerAfterPartPoints, xOf, yOf);
  const chartererPath = pointsToSvgPath(model.chartererAfterPartPoints, xOf, yOf);

  const inspection = inspectSplitMinute(model, scrubMin);
  const comparison = record.laytime?.calculation.comparison ?? null;

  return (
    <div data-testid="notary-split-timeline">
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px 20px',
          marginBottom: 10,
          fontSize: 14,
          color: 'var(--k7-quiet)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <i style={{ display: 'inline-block', width: 22, height: 3, background: '#eef3f7' }} />
          {copy.unifiedLegend}
        </span>
        {model.partsAtUtc !== null && (
          <>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <i style={{ display: 'inline-block', width: 22, height: 2.5, background: '#eef3f7' }} />
              {copy.ownerLegend}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <i style={{ display: 'inline-block', width: 22, borderTop: '2.5px dashed #57e0d2' }} />
              {copy.chartererLegend}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <i style={{ display: 'inline-block', width: 16, height: 12, background: 'rgba(226, 198, 142, 0.55)', border: '1px solid #e2c68e' }} />
              {copy.gapLegend}
            </span>
          </>
        )}
      </div>

      <svg
        ref={svgRef}
        className="k7-svg"
        style={{ height: svgHeight, direction: 'ltr' }}
        viewBox={`0 0 ${width} ${svgHeight}`}
        role="img"
        aria-label={copy.splitHeading}
        data-testid="notary-split-svg"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0) return;
          const rel = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / plotW));
          setScrubMin(Math.round(rel * model.totalMinutes));
        }}
      >
        <line x1={padL} x2={padL + plotW} y1={chartBottom} y2={chartBottom} stroke="rgba(178,198,214,0.35)" strokeWidth={1} />
        <line x1={padL} x2={padL + plotW} y1={chartTop} y2={chartTop} stroke="rgba(178,198,214,0.18)" strokeDasharray="4 4" strokeWidth={1} />

        {/* The screen's SINGLE gold area (#e2c68e): rendered ONLY between the parted owner & charterer clocks */}
        {model.gapSlices.length > 0 && (
          <g data-testid="notary-timeline-disagreement-gap">
            {model.gapSlices.map((g) => {
              const x1 = xOf(g.startOffsetMin).toFixed(1);
              const x2 = xOf(g.endOffsetMin).toFixed(1);
              const yo1 = yOf(g.ownerStartMin).toFixed(1);
              const yo2 = yOf(g.ownerEndMin).toFixed(1);
              const yc2 = yOf(g.chartererEndMin).toFixed(1);
              const yc1 = yOf(g.chartererStartMin).toFixed(1);
              return (
                <polygon
                  key={`${g.fromUtc}-${g.toUtc}`}
                  className="k7-gold-gap"
                  points={`${x1},${yo1} ${x2},${yo2} ${x2},${yc2} ${x1},${yc1}`}
                />
              );
            })}
          </g>
        )}

        {/* Unified single line while clocks agree */}
        {unifiedPath && (
          <path
            d={unifiedPath}
            fill="none"
            stroke="#eef3f7"
            strokeWidth={3}
            data-testid="notary-timeline-unified-line"
          />
        )}

        {/* Parted owner & charterer lines from exact disagreement minute onward */}
        {ownerPath && (
          <path
            d={ownerPath}
            fill="none"
            stroke="#eef3f7"
            strokeWidth={2.5}
            data-testid="notary-timeline-owner-line"
          />
        )}
        {chartererPath && (
          <path
            d={chartererPath}
            fill="none"
            stroke="#57e0d2"
            strokeWidth={2.5}
            strokeDasharray="7 4"
            data-testid="notary-timeline-charterer-line"
          />
        )}

        {/* Exact minute where clocks part */}
        {model.partsAtOffsetMin !== null && model.partsAtUtc !== null && (
          <g data-testid="notary-timeline-part-marker">
            <line
              x1={xOf(model.partsAtOffsetMin)}
              x2={xOf(model.partsAtOffsetMin)}
              y1={chartTop - 6}
              y2={chartBottom}
              stroke="#eef3f7"
              strokeDasharray="3 3"
              strokeWidth={1.2}
            />
            <circle
              cx={xOf(model.partsAtOffsetMin)}
              cy={yOf(model.ownerAfterPartPoints[0]?.countedMinutes ?? 0)}
              r={4.5}
              fill="#eef3f7"
            />
          </g>
        )}

        {/* Inspection cursor */}
        {inspection && (
          <line
            x1={xOf(inspection.minuteOffset)}
            x2={xOf(inspection.minuteOffset)}
            y1={chartTop}
            y2={chartBottom}
            stroke="rgba(87, 224, 210, 0.7)"
            strokeWidth={1}
          />
        )}

        {/* Axis labels (guaranteed >= 14px and non-colliding on 360px+) */}
        <text x={padL} y={20} className="k7-svg-strong">
          {formatHoursMinutes(model.maxCountedMinutes, copy.unknown)}
        </text>
        <text x={padL} y={chartBottom + 18}>
          {copy.utcAxisLabel(model.fromUtc.slice(5, 16).replace('T', ' '))}
        </text>
        <text x={padL + plotW} y={chartBottom + 18} textAnchor="end">
          {copy.utcAxisLabel(model.toUtc.slice(5, 16).replace('T', ' '))}
        </text>

        {/* Event & unrecorded gap track */}
        {model.eventMarkers.length > 0 && (
          <g data-testid="notary-timeline-events-track">
            <line x1={padL} x2={padL + plotW} y1={eventsTop + 14} y2={eventsTop + 14} stroke="rgba(178,198,214,0.25)" />
            {model.eventMarkers.map((ev) => {
              const x1 = xOf(ev.startOffsetMin);
              const x2 = Math.max(x1 + 3, xOf(ev.endOffsetMin));
              return ev.isGap ? (
                <rect
                  key={ev.id}
                  data-testid="notary-timeline-nodata-gap"
                  x={x1}
                  y={eventsTop + 6}
                  width={x2 - x1}
                  height={16}
                  fill="rgba(245, 179, 77, 0.18)"
                  stroke="#f5b34d"
                  strokeDasharray="4 3"
                />
              ) : (
                <rect
                  key={ev.id}
                  x={x1 - 1.5}
                  y={eventsTop + 7}
                  width={Math.max(3, x2 - x1)}
                  height={14}
                  fill="#57e0d2"
                />
              );
            })}
            <text x={padL} y={eventsTop + 42}>
              {model.eventMarkers.some((e) => e.isGap) ? copy.noDataGapLabel : `${model.eventMarkers.length} events`}
            </text>
          </g>
        )}
      </svg>

      <label className="k7-field" style={{ marginTop: 8 }}>
        <span>{copy.inspectScrubLabel}</span>
        <input
          type="range"
          className="k7-slider"
          data-testid="notary-timeline-scrubber"
          min={0}
          max={model.totalMinutes}
          value={Math.min(model.totalMinutes, scrubMin)}
          onChange={(e) => setScrubMin(Number(e.target.value))}
        />
      </label>

      {inspection && (
        <dl className="k7-dl" data-testid="notary-timeline-inspector">
          <div>
            <dt>{copy.partAtLabel}</dt>
            <dd data-testid="notary-timeline-parts-at">
              {model.partsAtUtc
                ? `${model.partsAtUtc.slice(0, 16).replace('T', ' ')} UTC · ${formatPortWallTime(model.partsAtUtc, model.utcOffsetMinutes)} (${formatUtcOffsetLabel(model.utcOffsetMinutes)})`
                : copy.clocksNeverPart}
            </dd>
          </div>
          <div>
            <dt>{copy.inspectScrubLabel}</dt>
            <dd>
              {copy.utcAndPortLine(
                inspection.utc.slice(0, 16).replace('T', ' '),
                inspection.portWallTime,
                inspection.offsetLabel,
              )}
            </dd>
          </div>
          {inspection.ownerCountedMinutes !== null && (
            <div>
              <dt>{copy.ownerLabel}</dt>
              <dd>
                {formatHoursMinutes(inspection.ownerCountedMinutes, copy.unknown)}
                {inspection.ownerClock ? ` · ${copy.clockLabels[inspection.ownerClock]}` : ''}
                {inspection.ownerClauseNumber ? ` · Cl. ${inspection.ownerClauseNumber}` : ''}
              </dd>
            </div>
          )}
          {inspection.chartererCountedMinutes !== null && (
            <div>
              <dt>{copy.chartererLabel}</dt>
              <dd>
                {formatHoursMinutes(inspection.chartererCountedMinutes, copy.unknown)}
                {inspection.chartererClock ? ` · ${copy.clockLabels[inspection.chartererClock]}` : ''}
                {inspection.chartererClauseNumber ? ` · Cl. ${inspection.chartererClauseNumber}` : ''}
              </dd>
            </div>
          )}
          {inspection.gapMinutes !== null && (
            <div>
              <dt>{copy.gapLegend}</dt>
              <dd data-testid="notary-timeline-gap-value">
                {formatHoursMinutes(inspection.gapMinutes, copy.unknown)}
              </dd>
            </div>
          )}
        </dl>
      )}

      {comparison && comparison.parts_at_utc === null && comparison.terms.length > 0 && (
        <p style={{ marginTop: 10, fontSize: 15, color: 'var(--k7-quiet)' }} data-testid="notary-timeline-terms-differ">
          {copy.termsDifferNote(comparison.terms.join(', '))}
        </p>
      )}
    </div>
  );
}
