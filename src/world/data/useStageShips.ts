/** The ships on the stage: the regional feed, and the sea the camera is looking at. */
import { useEffect, useMemo, useState } from 'react';
import { viewToAsk } from '../../services/viewShips';
import type { Box } from '../region';
import { fetchCellShips, fetchRegionShips, joinShips, type StageShips } from './ships';

const SETTLE_MS = 600;
const REFRESH_MS = 60_000;

export function useStageShips(view: Box | null): StageShips | null {
  const [region, setRegion] = useState<StageShips | null>(null);
  const [seen, setSeen] = useState<{ key: string; ships: StageShips } | null>(null);
  const ask = view && viewToAsk(view);
  // Empty while the view is too wide to list ships for.
  const key = ask ? [ask.west, ask.south, ask.east, ask.north].join() : '';

  useEffect(() => {
    const abort = new AbortController();
    const load = () => void fetchRegionShips(abort.signal).then((next) => {
      // A failed refresh keeps the last real positions, with their own times.
      if (!abort.signal.aborted) setRegion((previous) => (next.status === 'unknown' && previous?.status === 'ok' ? previous : next));
    });
    load();
    const every = setInterval(load, REFRESH_MS);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, []);

  useEffect(() => {
    if (!key) {
      setSeen(null);
      return;
    }
    const [west, south, east, north] = key.split(',').map(Number) as [number, number, number, number];
    const abort = new AbortController();
    const load = () => {
      if (document.hidden) return;
      void fetchCellShips({ west, south, east, north }, abort.signal).then((next) => {
        if (abort.signal.aborted) return;
        setSeen((previous) => (next.status === 'unknown' && previous?.key === key ? previous : { key, ships: next }));
      });
    };
    const settle = setTimeout(load, SETTLE_MS);
    const every = setInterval(load, REFRESH_MS);
    return () => {
      abort.abort();
      clearTimeout(settle);
      clearInterval(every);
    };
  }, [key]);

  return useMemo(() => joinShips(region, key ? (seen?.ships ?? null) : null), [region, seen, key]);
}
