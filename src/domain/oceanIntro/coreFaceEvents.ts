/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Sacred Logo as CAELUS Çekirdek's Face
 *
 * Emits and listens to `core:thinking`, `core:answering`, and `core:idle` CustomEvents
 * on `window` so both the current Çekirdek client boundary and future Prompt 19 streams
 * drive the sacred 3-crescent emblem halo directly with zero coupling.
 */

export type CoreFaceState = 'idle' | 'thinking' | 'answering';

export interface CoreFaceEventDetail {
  readonly source?: string;
  readonly timestampUtc?: string;
}

const VALID_STATES: readonly CoreFaceState[] = ['idle', 'thinking', 'answering'];

let latestCoreFaceState: CoreFaceState = 'idle';

export function getCoreFaceState(): CoreFaceState {
  return latestCoreFaceState;
}

export function resetCoreFaceStateForTests(): void {
  latestCoreFaceState = 'idle';
}

export function emitCoreFaceEvent(
  state: CoreFaceState,
  detail?: CoreFaceEventDetail
): void {
  if (!VALID_STATES.includes(state)) return;
  latestCoreFaceState = state;
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    const payload: CoreFaceEventDetail = {
      source: detail?.source ?? 'caelus-core-client',
      timestampUtc: detail?.timestampUtc ?? new Date().toISOString(),
    };
    window.dispatchEvent(new CustomEvent<CoreFaceEventDetail>(`core:${state}`, { detail: payload }));
  } catch {
    // ignore environments without CustomEvent
  }
}

export function subscribeCoreFaceState(
  listener: (state: CoreFaceState) => void
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const onThinking = () => {
    latestCoreFaceState = 'thinking';
    listener('thinking');
  };
  const onAnswering = () => {
    latestCoreFaceState = 'answering';
    listener('answering');
  };
  const onIdle = () => {
    latestCoreFaceState = 'idle';
    listener('idle');
  };

  window.addEventListener('core:thinking', onThinking);
  window.addEventListener('core:answering', onAnswering);
  window.addEventListener('core:idle', onIdle);

  return () => {
    window.removeEventListener('core:thinking', onThinking);
    window.removeEventListener('core:answering', onAnswering);
    window.removeEventListener('core:idle', onIdle);
  };
}
