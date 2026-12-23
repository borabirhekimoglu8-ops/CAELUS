/** The 24 chokepoints as a list: what the rings on the world show, in words. */
import { useState } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { Strait } from '../data/straits';

export function straitLine(strait: Strait): string {
  if (strait.daily === null) return pickLocaleText({ tr: `${strait.name}: bilinmiyor`, en: `${strait.name}: unknown` });
  const count = Math.round(strait.daily);
  const change =
    strait.disruption === 'drop'
      ? pickLocaleText({ tr: ', olağandan az', en: ', below usual' })
      : strait.disruption === 'surge'
        ? pickLocaleText({ tr: ', olağandan çok', en: ', above usual' })
        : '';
  return pickLocaleText({
    tr: `${strait.name}: günde ${count} geçiş (tahmin, ${strait.date})${change}`,
    en: `${strait.name}: ${count} transits a day (estimate, ${strait.date})${change}`,
  });
}

export function StraitList({ straits }: { straits: readonly Strait[] }) {
  const [open, setOpen] = useState(false);
  const known = straits.filter((s) => s.daily !== null).length;
  return (
    <details data-testid="world-stage-straits" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary style={{ cursor: 'pointer', minHeight: 24 }}>
        {pickLocaleText({ tr: `Dar geçitler: ${straits.length} geçidin ${known} tanesinde sayı var`, en: `Chokepoints: a count for ${known} of ${straits.length}` })}
      </summary>
      {open && (
        <>
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: '35vh', overflowY: 'auto' }}>
            {straits.map((s) => (
              <li key={s.id}>{straitLine(s)}</li>
            ))}
          </ol>
          <span style={{ color: 'var(--sea-quiet)' }}>{pickLocaleText({ tr: 'Kaynak: IMF PortWatch, uydu AIS tahmini.', en: 'Source: IMF PortWatch, estimates from satellite AIS.' })}</span>
        </>
      )}
    </details>
  );
}
