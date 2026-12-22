/**
 * The port stop (tek dünya Phase 4.1): the ships around the port draw the harbour, with its quays
 * and coast where they are published.
 */
import { useEffect, useState } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { Port } from '../data/ports';
import { fetchPortShape, hasShape, portBox, type PortShape } from '../data/portShape';
import type { StageShip, StageShips } from '../data/ships';
import { regionCounts } from '../region';
import { RegionFacts } from './RegionFacts';
import { ShipList } from './ShipList';

export function PortSheet({ id, port, feed, onShape, onPick }: { id: string; port: Port | null; feed: StageShips | null; onShape: (shape: PortShape | null) => void; onPick: (ship: StageShip) => void }) {
  // `undefined` while it is on its way.
  const [shape, setShape] = useState<PortShape | null | undefined>(hasShape(id) ? undefined : null);

  useEffect(() => {
    const abort = new AbortController();
    void fetchPortShape(id, abort.signal).then((next) => {
      if (abort.signal.aborted) return;
      setShape(next);
      onShape(next);
    });
    return () => {
      abort.abort();
      onShape(null);
    };
  }, [id, onShape]);

  const box = port && portBox(port);
  const counts = box && feed?.status === 'ok' ? regionCounts(box, feed) : null;

  return (
    <div data-testid="world-stage-port" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <strong>{port?.name ?? id}</strong>
      {port && <div>{port.unlocode} · {port.country}</div>}
      {counts && box && feed?.status === 'ok' && <RegionFacts counts={counts} feed={feed} view={box} />}
      {counts && counts.ships.length > 0 && <ShipList ships={counts.ships} onPick={onPick} />}
      <span data-testid="world-stage-port-shape" style={{ color: '#a9bccb' }}>
        {shape === undefined
          ? pickLocaleText({ tr: 'Rıhtım çizimi alınıyor…', en: 'Loading the harbour drawing…' })
          : shape
            ? `${pickLocaleText({ tr: 'Rıhtım, iskele ve kıyı', en: 'Quays, piers and coast' })}: ${shape.attribution}`
            : pickLocaleText({ tr: 'Rıhtım ve iskele çizimi: bilinmiyor.', en: 'Quays and piers: unknown.' })}
      </span>
    </div>
  );
}
