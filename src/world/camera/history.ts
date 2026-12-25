/**
 * Stops in the browser history: going somewhere adds an entry, the Back button returns the camera.
 */
import { normaliseStop, stopFromHash, stopToHash, type WorldStop } from './stops';

export interface HistoryHost {
  readonly location: { readonly hash: string };
  readonly history: {
    pushState: (data: unknown, unused: string, url: string) => void;
    replaceState: (data: unknown, unused: string, url: string) => void;
  };
  addEventListener: (type: 'popstate', listener: () => void) => void;
  removeEventListener: (type: 'popstate', listener: () => void) => void;
}

const sameSubject = (a: WorldStop, b: WorldStop) => a.kind === b.kind && a.id === b.id;

const isBareWorldHash = (hash: string) =>
  hash === '' || hash === '#' || hash === '#/' || /^#\/world\/?$/.test(hash);

export function connectStopHistory(host: HistoryHost, first: WorldStop, onStop: (stop: WorldStop) => void) {
  const initial = normaliseStop(first);
  let current = stopFromHash(host.location.hash) ?? initial;
  host.history.replaceState(null, '', stopToHash(current));
  const onPop = () => {
    const next = stopFromHash(host.location.hash) ?? (isBareWorldHash(host.location.hash) ? initial : null);
    if (!next) return;
    current = next;
    onStop(next);
  };
  host.addEventListener('popstate', onPop);
  return {
    current: () => current,
    /** Looking at the same subject from another angle rewrites the entry; a new subject adds one. */
    go(stop: WorldStop) {
      const next = normaliseStop(stop);
      const url = stopToHash(next);
      if (sameSubject(current, next)) host.history.replaceState(null, '', url);
      else host.history.pushState(null, '', url);
      current = next;
      onStop(next);
    },
    dispose: () => host.removeEventListener('popstate', onPop),
  };
}
