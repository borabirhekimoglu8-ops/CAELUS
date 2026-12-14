import { useEffect, useRef } from 'react';
import type { LoadResult } from './marketIntel';

/**
 * Runs `task` now and then every `everyMs`, but only while the page is visible. A hidden tab makes
 * no requests and burns no CPU; when the tab comes back it refreshes at once if the last run is
 * older than the interval.
 */
export function usePolling(task: () => void | Promise<void>, everyMs: number): void {
  const taskRef = useRef(task);
  taskRef.current = task;

  useEffect(() => {
    let lastRun = 0;
    let timer = 0;
    const run = () => {
      lastRun = Date.now();
      void taskRef.current();
    };
    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      run();
    };
    const onVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden && Date.now() - lastRun >= everyMs) run();
    };
    run();
    timer = window.setInterval(tick, everyMs);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [everyMs]);
}

/**
 * Keep the previous object when a refresh brought nothing new, so React does not redraw the page and
 * the map does not re-upload identical data.
 */
export function keepIfSame<T>(prev: LoadResult<T> | null, next: LoadResult<T>): LoadResult<T> {
  if (
    prev &&
    prev.fromCache === next.fromCache &&
    prev.error === next.error &&
    prev.asOf === next.asOf &&
    prev.data === next.data
  ) {
    return prev;
  }
  if (prev && prev.data && next.data) {
    const a = (prev.data as { generated_at?: string }).generated_at;
    const b = (next.data as { generated_at?: string }).generated_at;
    if (a && a === b && prev.fromCache === next.fromCache && prev.error === next.error) return prev;
  }
  return next;
}
