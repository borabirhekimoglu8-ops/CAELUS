import { useSyncExternalStore } from 'react';

/** A page draws one live scene at a time, so a phone or a small laptop keeps up. The sea goes first. */
let seas = 0;
const waiting = new Set<() => void>();
const tell = () => waiting.forEach((f) => f());

/** The sea starts drawing. Call what it returns when it stops. */
export function seaDraws(): () => void {
  seas += 1;
  tell();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    seas -= 1;
    tell();
  };
}

const subscribe = (f: () => void) => {
  waiting.add(f);
  return () => waiting.delete(f);
};

/** True while the sea is drawing, so another scene on the page waits. */
export const useSeaDraws = () => useSyncExternalStore(subscribe, () => seas > 0);
