/**
 * Split timeline geometry for Port-call Notary (Phase 6.3).
 *
 * Pure and deterministic: reads no clock, no locale and no random source.
 * While owner and charterer clocks agree, there is a single unified line (`unifiedPoints`).
 * At the exact minute of disagreement (`partsAtUtc`), the single line parts into `ownerAfterPartPoints`
 * and `chartererAfterPartPoints`, and `gapSlices` bounds the exact area between the two parted lines
 * so the UI can fill that disagreement gap as the screen's single gold area (`#e2c68e`).
 */
import type {
  LaytimeSegment,
  NotaryClause,
  NotaryEvent,
  NotaryInterruption,
  NotaryParty,
  NotaryRecord,
  SideCalculation,
} from './schema';

const MIN_MS = 60_000;

export type ClockRunning = 'off' | 'laytime' | 'demurrage';

export interface SplitPoint {
  readonly utc: string;
  readonly minuteOffset: number;
  readonly countedMinutes: number;
}

export interface SplitSlice {
  readonly fromUtc: string;
  readonly toUtc: string;
  readonly startOffsetMin: number;
  readonly endOffsetMin: number;
  readonly durationMin: number;
  readonly ownerState: LaytimeSegment['state'] | null;
  readonly chartererState: LaytimeSegment['state'] | null;
  readonly ownerClock: ClockRunning | null;
  readonly chartererClock: ClockRunning | null;
  readonly ownerCause: LaytimeSegment['cause'];
  readonly chartererCause: LaytimeSegment['cause'];
  readonly ownerCountedStart: number;
  readonly ownerCountedEnd: number;
  readonly chartererCountedStart: number;
  readonly chartererCountedEnd: number;
  readonly disagrees: boolean;
}

export interface SplitGapSlice {
  readonly fromUtc: string;
  readonly toUtc: string;
  readonly startOffsetMin: number;
  readonly endOffsetMin: number;
  readonly ownerStartMin: number;
  readonly ownerEndMin: number;
  readonly chartererStartMin: number;
  readonly chartererEndMin: number;
}

export interface TimelineEventMarker {
  readonly id: string;
  readonly code: string;
  readonly atUtc: string;
  readonly endUtc: string | null;
  readonly startOffsetMin: number;
  readonly endOffsetMin: number;
  readonly isGap: boolean;
  readonly sourceKind: NotaryEvent['source']['kind'];
  readonly providerOrTitle: string;
  readonly confidence: NotaryEvent['confidence'];
}

export interface SplitTimelineModel {
  readonly mode: 'empty' | 'events_only' | 'single_side' | 'two_sided';
  readonly singleSideParty: NotaryParty | null;
  readonly fromUtc: string | null;
  readonly toUtc: string | null;
  readonly totalMinutes: number;
  readonly utcOffsetMinutes: number;
  readonly currency: string | null;
  readonly partsAtUtc: string | null;
  readonly partsAtOffsetMin: number | null;
  readonly maxCountedMinutes: number;
  /** Single unified line while both clocks agree (or for the sole entered side). */
  readonly unifiedPoints: readonly SplitPoint[];
  /** Owner line starting at `partsAtUtc` when the two clocks part; empty if they never part. */
  readonly ownerAfterPartPoints: readonly SplitPoint[];
  /** Charterer line starting at `partsAtUtc` when the two clocks part; empty if they never part. */
  readonly chartererAfterPartPoints: readonly SplitPoint[];
  /** Exact slices after `partsAtUtc` where cumulative counted minutes or running clocks differ. */
  readonly gapSlices: readonly SplitGapSlice[];
  readonly slices: readonly SplitSlice[];
  readonly eventMarkers: readonly TimelineEventMarker[];
  readonly clauses: readonly NotaryClause[];
  readonly interruptions: readonly NotaryInterruption[];
}

export interface MinuteInspection {
  readonly utc: string;
  readonly portWallTime: string;
  readonly offsetLabel: string;
  readonly minuteOffset: number;
  readonly partedYet: boolean;
  readonly ownerCountedMinutes: number | null;
  readonly chartererCountedMinutes: number | null;
  readonly gapMinutes: number | null;
  readonly ownerClock: ClockRunning | null;
  readonly chartererClock: ClockRunning | null;
  readonly ownerClauseNumber: string | null;
  readonly chartererClauseNumber: string | null;
  readonly ownerInterruptionKind: NotaryInterruption['kind'] | null;
  readonly chartererInterruptionKind: NotaryInterruption['kind'] | null;
  readonly activeEvents: readonly TimelineEventMarker[];
}

const toMin = (utc: string): number => Math.round(Date.parse(utc) / MIN_MS);
const fromMin = (m: number): string => new Date(m * MIN_MS).toISOString();

function clockOfState(state: LaytimeSegment['state'] | undefined): ClockRunning {
  if (state === 'laytime' || state === 'demurrage') return state;
  return 'off';
}

function countsMinute(state: LaytimeSegment['state'] | undefined): boolean {
  return state === 'laytime' || state === 'demurrage';
}

export function formatUtcOffsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

export function formatPortWallTime(utc: string, utcOffsetMinutes: number): string {
  const shifted = new Date(Date.parse(utc) + utcOffsetMinutes * MIN_MS).toISOString();
  return `${shifted.slice(0, 10)} ${shifted.slice(11, 16)}`;
}

function sourceLabel(event: NotaryEvent): string {
  switch (event.source.kind) {
    case 'ais':
      return event.source.provider;
    case 'weather':
      return event.source.provider;
    case 'document':
      return event.source.title;
    case 'manual':
      return event.source.entered_by;
  }
}

function buildEventMarkers(events: readonly NotaryEvent[], originMin: number): TimelineEventMarker[] {
  return events.map((e) => {
    const startMin = toMin(e.at_utc);
    const endMin = e.end_utc ? toMin(e.end_utc) : startMin;
    return {
      id: e.id,
      code: e.code,
      atUtc: e.at_utc,
      endUtc: e.end_utc,
      startOffsetMin: startMin - originMin,
      endOffsetMin: endMin - originMin,
      isGap: e.code === 'no_data',
      sourceKind: e.source.kind,
      providerOrTitle: sourceLabel(e),
      confidence: e.confidence,
    };
  });
}

function buildSingleSidePoints(side: SideCalculation, originMin: number): { points: SplitPoint[]; slices: SplitSlice[]; maxCounted: number } {
  const points: SplitPoint[] = [];
  const slices: SplitSlice[] = [];
  let counted = 0;
  for (let i = 0; i < side.segments.length; i += 1) {
    const seg = side.segments[i]!;
    const sMin = toMin(seg.from_utc) - originMin;
    const eMin = toMin(seg.to_utc) - originMin;
    if (i === 0) {
      points.push({ utc: seg.from_utc, minuteOffset: sMin, countedMinutes: 0 });
    }
    const startCounted = counted;
    if (countsMinute(seg.state)) {
      counted += seg.minutes;
    }
    points.push({ utc: seg.to_utc, minuteOffset: eMin, countedMinutes: counted });
    slices.push({
      fromUtc: seg.from_utc,
      toUtc: seg.to_utc,
      startOffsetMin: sMin,
      endOffsetMin: eMin,
      durationMin: seg.minutes,
      ownerState: seg.state,
      chartererState: null,
      ownerClock: clockOfState(seg.state),
      chartererClock: null,
      ownerCause: seg.cause,
      chartererCause: null,
      ownerCountedStart: startCounted,
      ownerCountedEnd: counted,
      chartererCountedStart: 0,
      chartererCountedEnd: 0,
      disagrees: false,
    });
  }
  return { points, slices, maxCounted: Math.max(1, counted) };
}

export function buildSplitTimelineModel(record: Pick<NotaryRecord, 'events' | 'laytime'>): SplitTimelineModel {
  const events = record.events;
  const laytime = record.laytime;
  const owner = laytime?.calculation.owner ?? null;
  const charterer = laytime?.calculation.charterer ?? null;
  const comparison = laytime?.calculation.comparison ?? null;
  const utcOffsetMinutes = laytime?.case.utc_offset_minutes ?? (events[0]?.utc_offset_minutes ?? 0);
  const currency = laytime?.case.currency ?? null;
  const clauses = laytime?.case.clauses ?? [];
  const interruptions = laytime?.case.interruptions ?? [];

  const allBoundsMin: number[] = [];
  for (const e of events) {
    allBoundsMin.push(toMin(e.at_utc));
    if (e.end_utc) allBoundsMin.push(toMin(e.end_utc));
  }
  for (const side of [owner, charterer]) {
    if (!side) continue;
    for (const seg of side.segments) {
      allBoundsMin.push(toMin(seg.from_utc), toMin(seg.to_utc));
    }
  }

  if (allBoundsMin.length === 0) {
    return {
      mode: 'empty',
      singleSideParty: null,
      fromUtc: null,
      toUtc: null,
      totalMinutes: 0,
      utcOffsetMinutes,
      currency,
      partsAtUtc: null,
      partsAtOffsetMin: null,
      maxCountedMinutes: 1,
      unifiedPoints: [],
      ownerAfterPartPoints: [],
      chartererAfterPartPoints: [],
      gapSlices: [],
      slices: [],
      eventMarkers: [],
      clauses,
      interruptions,
    };
  }

  const minBound = Math.min(...allBoundsMin);
  const maxBound = Math.max(...allBoundsMin);
  const totalMinutes = Math.max(1, maxBound - minBound);
  const fromUtc = fromMin(minBound);
  const toUtc = fromMin(maxBound);
  const eventMarkers = buildEventMarkers(events, minBound);

  if (!owner && !charterer) {
    return {
      mode: 'events_only',
      singleSideParty: null,
      fromUtc,
      toUtc,
      totalMinutes,
      utcOffsetMinutes,
      currency,
      partsAtUtc: null,
      partsAtOffsetMin: null,
      maxCountedMinutes: 1,
      unifiedPoints: [],
      ownerAfterPartPoints: [],
      chartererAfterPartPoints: [],
      gapSlices: [],
      slices: [],
      eventMarkers,
      clauses,
      interruptions,
    };
  }

  if (!owner || !charterer) {
    const soleParty: NotaryParty = owner ? 'owner' : 'charterer';
    const sole = (owner ?? charterer)!;
    const single = buildSingleSidePoints(sole, minBound);
    const normalizedSlices =
      soleParty === 'owner'
        ? single.slices
        : single.slices.map((s) => ({
            ...s,
            ownerState: null,
            chartererState: s.ownerState,
            ownerClock: null,
            chartererClock: s.ownerClock,
            ownerCause: null,
            chartererCause: s.ownerCause,
            ownerCountedStart: 0,
            ownerCountedEnd: 0,
            chartererCountedStart: s.ownerCountedStart,
            chartererCountedEnd: s.ownerCountedEnd,
          }));
    return {
      mode: 'single_side',
      singleSideParty: soleParty,
      fromUtc,
      toUtc,
      totalMinutes,
      utcOffsetMinutes,
      currency,
      partsAtUtc: null,
      partsAtOffsetMin: null,
      maxCountedMinutes: single.maxCounted,
      unifiedPoints: single.points,
      ownerAfterPartPoints: [],
      chartererAfterPartPoints: [],
      gapSlices: [],
      slices: normalizedSlices,
      eventMarkers,
      clauses,
      interruptions,
    };
  }

  const cuts = [...new Set([...owner.segments, ...charterer.segments].flatMap((s) => [s.from_utc, s.to_utc]))].sort();
  const segAt = (side: SideCalculation, utc: string) => side.segments.find((s) => s.from_utc <= utc && utc < s.to_utc);

  const slices: SplitSlice[] = [];
  let ownerCounted = 0;
  let chartererCounted = 0;

  for (let i = 0; i + 1 < cuts.length; i += 1) {
    const sliceFrom = cuts[i]!;
    const sliceTo = cuts[i + 1]!;
    const sOff = toMin(sliceFrom) - minBound;
    const eOff = toMin(sliceTo) - minBound;
    const dur = eOff - sOff;
    if (dur <= 0) continue;

    const oSeg = segAt(owner, sliceFrom);
    const cSeg = segAt(charterer, sliceFrom);
    const oClock = oSeg ? clockOfState(oSeg.state) : 'off';
    const cClock = cSeg ? clockOfState(cSeg.state) : 'off';
    const oStart = ownerCounted;
    const cStart = chartererCounted;
    if (oSeg && countsMinute(oSeg.state)) ownerCounted += dur;
    if (cSeg && countsMinute(cSeg.state)) chartererCounted += dur;

    slices.push({
      fromUtc: sliceFrom,
      toUtc: sliceTo,
      startOffsetMin: sOff,
      endOffsetMin: eOff,
      durationMin: dur,
      ownerState: oSeg?.state ?? null,
      chartererState: cSeg?.state ?? null,
      ownerClock: oClock,
      chartererClock: cClock,
      ownerCause: oSeg?.cause ?? null,
      chartererCause: cSeg?.cause ?? null,
      ownerCountedStart: oStart,
      ownerCountedEnd: ownerCounted,
      chartererCountedStart: cStart,
      chartererCountedEnd: chartererCounted,
      disagrees: oClock !== cClock,
    });
  }

  const partsAtUtc = comparison?.parts_at_utc ?? slices.find((s) => s.disagrees)?.fromUtc ?? null;
  const partsAtOffsetMin = partsAtUtc !== null ? toMin(partsAtUtc) - minBound : null;
  const maxCountedMinutes = Math.max(1, ownerCounted, chartererCounted);

  const unifiedPoints: SplitPoint[] = [];
  const ownerAfterPartPoints: SplitPoint[] = [];
  const chartererAfterPartPoints: SplitPoint[] = [];
  const gapSlices: SplitGapSlice[] = [];

  for (const s of slices) {
    if (partsAtUtc === null || s.toUtc <= partsAtUtc) {
      if (unifiedPoints.length === 0) {
        unifiedPoints.push({ utc: s.fromUtc, minuteOffset: s.startOffsetMin, countedMinutes: s.ownerCountedStart });
      }
      unifiedPoints.push({ utc: s.toUtc, minuteOffset: s.endOffsetMin, countedMinutes: s.ownerCountedEnd });
    } else {
      if (unifiedPoints.length === 0 && s.fromUtc === partsAtUtc) {
        // Disagreement starts at the very first minute: anchor the split origin at partsAtUtc.
        unifiedPoints.push({ utc: s.fromUtc, minuteOffset: s.startOffsetMin, countedMinutes: s.ownerCountedStart });
      }
      if (ownerAfterPartPoints.length === 0) {
        ownerAfterPartPoints.push({ utc: s.fromUtc, minuteOffset: s.startOffsetMin, countedMinutes: s.ownerCountedStart });
        chartererAfterPartPoints.push({ utc: s.fromUtc, minuteOffset: s.startOffsetMin, countedMinutes: s.chartererCountedStart });
      }
      ownerAfterPartPoints.push({ utc: s.toUtc, minuteOffset: s.endOffsetMin, countedMinutes: s.ownerCountedEnd });
      chartererAfterPartPoints.push({ utc: s.toUtc, minuteOffset: s.endOffsetMin, countedMinutes: s.chartererCountedEnd });

      if (s.ownerCountedStart !== s.chartererCountedStart || s.ownerCountedEnd !== s.chartererCountedEnd) {
        gapSlices.push({
          fromUtc: s.fromUtc,
          toUtc: s.toUtc,
          startOffsetMin: s.startOffsetMin,
          endOffsetMin: s.endOffsetMin,
          ownerStartMin: s.ownerCountedStart,
          ownerEndMin: s.ownerCountedEnd,
          chartererStartMin: s.chartererCountedStart,
          chartererEndMin: s.chartererCountedEnd,
        });
      }
    }
  }

  return {
    mode: 'two_sided',
    singleSideParty: null,
    fromUtc,
    toUtc,
    totalMinutes,
    utcOffsetMinutes,
    currency,
    partsAtUtc,
    partsAtOffsetMin,
    maxCountedMinutes,
    unifiedPoints,
    ownerAfterPartPoints,
    chartererAfterPartPoints,
    gapSlices,
    slices,
    eventMarkers,
    clauses,
    interruptions,
  };
}

function interpolateInSlice(startCounted: number, endCounted: number, startOff: number, endOff: number, minuteOffset: number): number {
  if (endOff <= startOff) return startCounted;
  const clamped = Math.max(startOff, Math.min(endOff, minuteOffset));
  if (endCounted === startCounted) return startCounted;
  return startCounted + (clamped - startOff);
}

export function inspectSplitMinute(model: SplitTimelineModel, rawMinuteOffset: number): MinuteInspection | null {
  if (!model.fromUtc) return null;
  const minuteOffset = Math.max(0, Math.min(model.totalMinutes, Math.round(rawMinuteOffset)));
  const utc = fromMin(toMin(model.fromUtc) + minuteOffset);
  const portWallTime = formatPortWallTime(utc, model.utcOffsetMinutes);
  const offsetLabel = formatUtcOffsetLabel(model.utcOffsetMinutes);

  const slice =
    model.slices.find((s) => minuteOffset >= s.startOffsetMin && minuteOffset < s.endOffsetMin) ??
    model.slices[model.slices.length - 1] ??
    null;

  const clauseNum = (cause: LaytimeSegment['cause']) => {
    if (!cause?.clause_id) return null;
    return model.clauses.find((c) => c.id === cause.clause_id)?.number ?? cause.clause_id;
  };
  const interruptionKind = (cause: LaytimeSegment['cause']) => {
    if (!cause?.interruption_id) return null;
    return model.interruptions.find((i) => i.id === cause.interruption_id)?.kind ?? null;
  };

  let ownerCountedMinutes: number | null = null;
  let chartererCountedMinutes: number | null = null;
  if (slice) {
    if (model.mode === 'two_sided' || model.singleSideParty === 'owner') {
      ownerCountedMinutes = interpolateInSlice(
        slice.ownerCountedStart,
        slice.ownerCountedEnd,
        slice.startOffsetMin,
        slice.endOffsetMin,
        minuteOffset,
      );
    }
    if (model.mode === 'two_sided' || model.singleSideParty === 'charterer') {
      chartererCountedMinutes = interpolateInSlice(
        slice.chartererCountedStart,
        slice.chartererCountedEnd,
        slice.startOffsetMin,
        slice.endOffsetMin,
        minuteOffset,
      );
    }
  }

  const activeEvents = model.eventMarkers.filter((e) =>
    e.endUtc === null
      ? Math.abs(e.startOffsetMin - minuteOffset) <= Math.max(1, Math.round(model.totalMinutes * 0.005))
      : minuteOffset >= e.startOffsetMin && minuteOffset <= e.endOffsetMin,
  );

  return {
    utc,
    portWallTime,
    offsetLabel,
    minuteOffset,
    partedYet: model.partsAtOffsetMin !== null && minuteOffset >= model.partsAtOffsetMin,
    ownerCountedMinutes,
    chartererCountedMinutes,
    gapMinutes:
      ownerCountedMinutes !== null && chartererCountedMinutes !== null ? ownerCountedMinutes - chartererCountedMinutes : null,
    ownerClock: slice?.ownerClock ?? null,
    chartererClock: slice?.chartererClock ?? null,
    ownerClauseNumber: slice ? clauseNum(slice.ownerCause) : null,
    chartererClauseNumber: slice ? clauseNum(slice.chartererCause) : null,
    ownerInterruptionKind: slice ? interruptionKind(slice.ownerCause) : null,
    chartererInterruptionKind: slice ? interruptionKind(slice.chartererCause) : null,
    activeEvents,
  };
}
