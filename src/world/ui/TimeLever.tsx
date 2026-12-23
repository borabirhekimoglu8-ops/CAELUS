/**
 * The one time lever (tek dünya Phase 1.4). The left end is as far back as the recorded history
 * goes, the right end as far ahead as a measured horizon reaches; with neither it cannot be moved.
 */

export interface TimeLeverProps {
  offsetH: number;
  /** Non-positive. */
  minOffsetH: number;
  /** Non-negative. */
  maxOffsetH: number;
  /** The words for a position, including 0 (now). */
  format: (offsetH: number) => string;
  /** The raw value under the thumb; the caller snaps it to what the data allows. */
  onMove: (rawOffsetH: number) => void;
  ariaLabel: string;
  valueTestId: string;
  sliderTestId: string;
}

export function TimeLever({ offsetH, minOffsetH, maxOffsetH, format, onMove, ariaLabel, valueTestId, sliderTestId }: TimeLeverProps) {
  const fixed = minOffsetH === 0 && maxOffsetH === 0;
  const past = offsetH < 0;
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--sea-quiet)' }}>
        <span>{format(minOffsetH)}</span>
        <strong data-testid={valueTestId} style={{ color: past ? 'var(--sea-quiet)' : 'var(--sea-text)' }}>
          {format(offsetH)}
        </strong>
        <span>{format(maxOffsetH)}</span>
      </div>
      <input
        type="range"
        data-testid={sliderTestId}
        aria-label={ariaLabel}
        aria-valuetext={format(offsetH)}
        min={minOffsetH}
        max={maxOffsetH}
        step={1}
        value={Math.max(minOffsetH, Math.min(maxOffsetH, offsetH))}
        disabled={fixed}
        onChange={(e) => onMove(Number(e.currentTarget.value))}
        style={{
          width: '100%',
          accentColor: past ? 'var(--sea-quiet)' : 'var(--sea-live)',
          borderRadius: '0px',
          cursor: fixed ? 'not-allowed' : 'pointer',
        }}
      />
    </>
  );
}
