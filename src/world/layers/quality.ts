/**
 * The world's quality ladder (tek dünya Phase 1.5). Frame time is measured while the world is
 * moving; a slow machine first loses wave detail and only then pixel ratio. Steps back up need a
 * much faster picture for much longer (hysteresis), and a step that turned out too slow is waited
 * on twice as long the next time, so the picture does not flicker between two steps.
 */

export interface QualityStep {
  /** `reduced` draws the sea with fewer wave octaves. */
  readonly waveDetail: 'full' | 'reduced';
  /** The highest device pixel ratio to render at. */
  readonly dprCap: number;
}

export const QUALITY_STEPS: readonly QualityStep[] = [
  { waveDetail: 'full', dprCap: 2 },
  { waveDetail: 'reduced', dprCap: 2 },
  { waveDetail: 'reduced', dprCap: 1.25 },
  { waveDetail: 'reduced', dprCap: 1 },
];

/** Frames per judgement. */
export const WINDOW = 40;
/** A median gap above this is too slow: the spec's floor is 30 fps. */
export const SLOW_MS = 1000 / 30 + 1;
/** A median gap below this leaves room for the step above (about 50 fps). */
export const FAST_MS = 20;
/** Fast windows in a row before the first try upwards. */
export const FAST_WINDOWS = 5;
const MAX_WAIT = FAST_WINDOWS * 16;
/** A longer gap is idle time (the map only draws when something changes), not a slow frame. */
const IDLE_GAP_MS = 250;

export interface QualityLadder {
  readonly step: () => QualityStep;
  readonly index: () => number;
  /** Feed the timestamp of every drawn frame. */
  frame(nowMs: number): void;
  subscribe(listener: (step: QualityStep) => void): () => void;
}

export function createQualityLadder(): QualityLadder {
  let index = 0;
  let last: number | null = null;
  let samples: number[] = [];
  let fastRun = 0;
  let wait = FAST_WINDOWS;
  let cameFromBelow = false;
  const listeners = new Set<(step: QualityStep) => void>();

  const move = (to: number) => {
    index = to;
    fastRun = 0;
    for (const listener of listeners) listener(QUALITY_STEPS[index]!);
  };

  const judge = (medianMs: number) => {
    if (medianMs > SLOW_MS) {
      fastRun = 0;
      if (index === QUALITY_STEPS.length - 1) return;
      // The step just climbed to could not be held: wait longer before trying it again.
      if (cameFromBelow) wait = Math.min(MAX_WAIT, wait * 2);
      cameFromBelow = false;
      move(index + 1);
      return;
    }
    if (medianMs >= FAST_MS || index === 0) {
      fastRun = 0;
      return;
    }
    fastRun += 1;
    if (fastRun < wait) return;
    cameFromBelow = true;
    move(index - 1);
  };

  return {
    step: () => QUALITY_STEPS[index]!,
    index: () => index,
    frame(nowMs) {
      const gap = last === null ? 0 : nowMs - last;
      last = nowMs;
      // One long pause ends the window; the frames around it are not compared.
      if (gap <= 0 || gap > IDLE_GAP_MS) {
        samples = [];
        return;
      }
      samples.push(gap);
      if (samples.length < WINDOW) return;
      const median = [...samples].sort((a, b) => a - b)[WINDOW >> 1]!;
      samples = [];
      judge(median);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
