/** Every ship drawn on the world, reachable by keyboard and screen reader as an ordered list. */
import { useState } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { StageShip } from '../data/ships';

export function ShipList({ ships, onPick }: { ships: readonly StageShip[]; onPick: (ship: StageShip) => void }) {
  const [open, setOpen] = useState(false);
  const sorted = open ? [...ships].sort((a, b) => a.name.localeCompare(b.name)) : [];
  return (
    <details data-testid="world-stage-list" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary style={{ cursor: 'pointer', minHeight: 24 }}>{pickLocaleText({ tr: 'Gemi listesi', en: 'List of ships' })}</summary>
      <ol style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: '35vh', overflowY: 'auto' }}>
        {sorted.map((ship) => (
          <li key={ship.mmsi}>
            <button type="button" onClick={() => onPick(ship)} style={{ background: 'transparent', color: 'var(--sea-text)', border: 0, borderRadius: 0, padding: '4px 0', fontSize: 14, cursor: 'pointer', textAlign: 'left' }}>
              {ship.name}
            </button>
          </li>
        ))}
      </ol>
    </details>
  );
}
