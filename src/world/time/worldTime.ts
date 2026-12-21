/**
 * The world's one time (tek dünya Phase 1.4): a moment `now` was anchored at, and how far the
 * lever stands from it. Every layer reads it; no layer keeps its own offset or anchor.
 *
 * It holds the position only. Which positions may be chosen (recorded history to the past,
 * measured horizons to the future) is decided by the caller, from data.
 */

export type TimeMode = 'past' | 'live' | 'future';

export interface WorldTime {
  /** When the current view of "now" was taken, epoch ms. */
  readonly anchorMs: number;
  /** Hours from the anchor: negative is the past, 0 is live, positive is the future. */
  readonly offsetH: number;
  /** The moment on show, epoch ms. */
  readonly atMs: number;
  readonly mode: TimeMode;
}

export interface WorldClock {
  /** The snapshot; the same object until the time changes. */
  get(): WorldTime;
  /** The real time now, for ages of live data. */
  now(): number;
  /** Moves the lever. A value that is not a finite number is ignored. */
  setOffsetH(offsetH: number): void;
  /** Back to live, with `now` taken afresh. */
  goLive(): void;
  subscribe(listener: () => void): () => void;
}

const HOUR_MS = 3_600_000;

function snapshot(anchorMs: number, offsetH: number): WorldTime {
  return Object.freeze({
    anchorMs,
    offsetH,
    atMs: anchorMs + offsetH * HOUR_MS,
    mode: offsetH < 0 ? 'past' : offsetH > 0 ? 'future' : 'live',
  });
}

export function createWorldClock(clock: () => number): WorldClock {
  let time = snapshot(clock(), 0);
  const listeners = new Set<() => void>();

  const set = (next: WorldTime) => {
    if (next.anchorMs === time.anchorMs && next.offsetH === time.offsetH) return;
    time = next;
    for (const listener of listeners) listener();
  };

  return {
    get: () => time,
    now: clock,
    setOffsetH(offsetH) {
      if (!Number.isFinite(offsetH)) return;
      // `|| 0` turns -0 into 0.
      set(snapshot(time.anchorMs, offsetH || 0));
    },
    goLive() {
      set(snapshot(clock(), 0));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const worldClock = createWorldClock(() => Date.now());
