/** The day's tour: one button to start, then one sentence per place. The person sets the pace. */
import { useEffect, useState } from 'react';
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import { loadClientProjectionContext } from '../../domain/seaTwin/clientRouteContext';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { WorldStop } from '../camera/stops';
import type { MyShip } from '../data/myShips';
import type { Port } from '../data/ports';
import type { SeaGrid } from '../data/seaGrid';
import type { StageShip } from '../data/ships';
import type { Strait } from '../data/straits';
import { worldClock } from '../time/worldTime';
import { tourStops, type TourStop } from '../tour/stops';

export interface DayTourProps {
  readonly waves: SeaGrid<WaveGridFile> | null;
  readonly ships: readonly StageShip[];
  readonly myShips: readonly MyShip[];
  readonly straits: readonly Strait[] | null;
  readonly ports: readonly Port[];
  readonly onShip: (ship: StageShip) => void;
  readonly onPlace: (stop: WorldStop) => void;
}

const button: React.CSSProperties = { background: 'transparent', color: 'var(--sea-text)', border: '1px solid var(--sea-live)', borderRadius: 0, padding: '6px 10px', fontSize: 14, cursor: 'pointer' };

export function DayTour({ waves, ships, myShips, straits, ports, onShip, onPlace }: DayTourProps) {
  const [tour, setTour] = useState<{ stops: readonly TourStop[]; at: number } | null>(null);
  const [state, setState] = useState<'ready' | 'picking' | 'empty'>('ready');
  const stop = tour?.stops[tour.at] ?? null;

  // After the visit, not with it: the ship stop being left puts the clock back to now.
  useEffect(() => {
    if (!stop) return;
    const later = setTimeout(() => {
      worldClock.goLive();
      if (stop.atMs !== null) worldClock.setOffsetH(Math.max(0, Math.round((stop.atMs - worldClock.now()) / 3_600_000)));
    });
    return () => clearTimeout(later);
  }, [stop]);

  const visit = (stops: readonly TourStop[], at: number) => {
    const { to } = stops[at]!;
    setTour({ stops, at });
    if ('ship' in to) onShip(to.ship);
    else onPlace(to.place);
  };
  const start = async () => {
    setState('picking');
    const sea = await loadClientProjectionContext().catch(() => null);
    const stops = tourStops({ waves: waves?.status === 'ok' ? waves : null, ships, myShips, straits, ports, sea, nowMs: worldClock.now() });
    setState(stops.length ? 'ready' : 'empty');
    if (stops.length) visit(stops, 0);
  };
  const end = () => {
    setTour(null);
    worldClock.goLive();
  };

  if (!tour || !stop) {
    return (
      <div data-testid="world-stage-tour">
        <button type="button" data-testid="world-stage-tour-start" disabled={state === 'picking'} onClick={() => void start()} style={button}>
          {pickLocaleText({ tr: 'Günün turu', en: 'Tour of the day' })}
        </button>
        {state === 'empty' && <p style={{ margin: '4px 0 0' }}>{pickLocaleText({ tr: 'Tur için gereken veriler şu an okunamıyor.', en: 'The data for the tour cannot be read right now.' })}</p>}
      </div>
    );
  }
  const last = tour.at === tour.stops.length - 1;
  return (
    <div data-testid="world-stage-tour" data-tour-stop={stop.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p aria-live="polite" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
        {stop.text}
        <span style={{ display: 'block', fontSize: 14, fontWeight: 400, color: 'var(--sea-quiet)' }}>
          {tour.at + 1} / {tour.stops.length} · {stop.source}
        </span>
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        {!last && (
          <button type="button" data-testid="world-stage-tour-next" onClick={() => visit(tour.stops, tour.at + 1)} style={button}>
            {pickLocaleText({ tr: 'Sonraki', en: 'Next' })}
          </button>
        )}
        <button type="button" data-testid="world-stage-tour-end" onClick={end} style={button}>
          {pickLocaleText({ tr: 'Turu bitir', en: 'End the tour' })}
        </button>
      </div>
    </div>
  );
}
