/** Keeps the live ships of the current map view up to date: after every move, and once a minute. */
import { useEffect, useMemo, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';
import { fetchViewShips, mergeVessels, type ViewCoverage, type ViewShips } from '../services/viewShips';

const SETTLE_MS = 600;
const REFRESH_MS = 60_000;

export function useViewShips(
  map: maplibregl.Map | null,
  base: readonly LiveAisVesselTarget[]
): { vessels: LiveAisVesselTarget[]; coverage: ViewCoverage | null } {
  const [view, setView] = useState<ViewShips | null>(null);

  useEffect(() => {
    if (!map) return;
    let ctrl: AbortController | null = null;
    let settle = 0;
    const load = async () => {
      if (document.hidden) return;
      ctrl?.abort();
      const own = new AbortController();
      ctrl = own;
      const b = map.getBounds();
      const next = await fetchViewShips({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, own.signal);
      if (!own.signal.aborted) setView(next);
    };
    const onMove = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(() => void load(), SETTLE_MS);
    };
    onMove();
    map.on('moveend', onMove);
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      ctrl?.abort();
      window.clearTimeout(settle);
      window.clearInterval(timer);
      map.off('moveend', onMove);
    };
  }, [map]);

  const vessels = useMemo(() => mergeVessels(base, view?.vessels ?? []), [base, view]);
  return { vessels, coverage: view?.coverage ?? null };
}
