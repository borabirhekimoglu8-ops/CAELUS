/** Find any port by name or UN/LOCODE and go to it. */
import { useState } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';
import { searchPorts, type Port } from '../data/ports';

export function PortSearch({ ports, onPick }: { ports: readonly Port[]; onPick: (port: Port) => void }) {
  const [query, setQuery] = useState('');
  const found = searchPorts(ports, query);
  const label = pickLocaleText({ tr: `Liman ara (${ports.length} liman)`, en: `Search ports (${ports.length})` });
  return (
    <div data-testid="world-stage-ports">
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ width: '100%', boxSizing: 'border-box', background: 'transparent', color: 'var(--sea-text)', border: '1px solid var(--sea-coast)', borderRadius: 0, padding: '6px 8px', fontSize: 14 }}
      />
      {query.trim().length >= 2 && (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: '35vh', overflowY: 'auto' }}>
          {found.map((port) => (
            <li key={port.unlocode}>
              <button type="button" onClick={() => { setQuery(''); onPick(port); }} style={{ background: 'transparent', color: 'var(--sea-text)', border: 0, borderRadius: 0, padding: '4px 0', fontSize: 14, cursor: 'pointer', textAlign: 'left' }}>
                {port.name} · {port.unlocode}
              </button>
            </li>
          ))}
          {found.length === 0 && <li>{pickLocaleText({ tr: 'Bu adla liman bulunamadı.', en: 'No port found by that name.' })}</li>}
        </ul>
      )}
    </div>
  );
}
