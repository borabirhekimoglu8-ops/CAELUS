/**
 * Main-thread frame slicing helpers to prevent long tasks (> 50–150 ms) during
 * GLB parsing, texture setup, and heavy stage initialization.
 *
 * In jsdom / non-browser test runtimes every slice resolves synchronously on a microtask
 * so unit tests stay deterministic and fast.
 */

const isTestRuntime = (): boolean =>
  typeof window === 'undefined' ||
  (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''));

/**
 * Yields back to the browser event loop / next animation frame between heavy work steps.
 */
export function yieldToMainFrame(): Promise<void> {
  if (isTestRuntime()) return Promise.resolve();
  const sched = (globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof sched?.yield === 'function') {
    return sched.yield();
  }
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Schedules a non-urgent setup slice via `requestIdleCallback` when available,
 * falling back to a single animation frame / short macrotask. Returns a cancel callback.
 */
export function scheduleIdleSlice(fn: () => void, timeoutMs = 120): () => void {
  if (isTestRuntime()) {
    fn();
    return () => {};
  }
  const win = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(fn, { timeout: timeoutMs });
    return () => win.cancelIdleCallback?.(id);
  }
  const tid = window.setTimeout(fn, 16);
  return () => window.clearTimeout(tid);
}
