/** Active tropical storms in words, or plainly that there are none, or that it is not known. */
import { pickLocaleText } from '../../i18n/activeLocale';
import type { Cyclones } from '../data/cyclones';

export function StormList({ cyclones }: { cyclones: Cyclones }) {
  if (cyclones.status === 'unknown') {
    return (
      <p data-testid="world-stage-storms" style={{ margin: 0 }}>
        {pickLocaleText({ tr: 'Tropik fırtınalar: bilinmiyor.', en: 'Tropical storms: unknown.' })}
      </p>
    );
  }
  const at = cyclones.observedUtc ? new Date(cyclones.observedUtc).toLocaleString() : pickLocaleText({ tr: 'zaman bilinmiyor', en: 'time unknown' });
  const source = `GDACS · ${at}${cyclones.stale ? ` · ${pickLocaleText({ tr: 'eski', en: 'old' })}` : ''}`;
  return (
    <div data-testid="world-stage-storms">
      {cyclones.storms.length === 0 ? (
        <p style={{ margin: 0 }}>{pickLocaleText({ tr: 'Etkin tropik fırtına yok.', en: 'No active tropical storm.' })}</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {cyclones.storms.map((storm) => (
            <li key={storm.eventId}>
              {storm.name}
              {storm.maxWindKmh === null
                ? ''
                : pickLocaleText({ tr: `: en yüksek rüzgâr ${Math.round(storm.maxWindKmh)} km/sa`, en: `: maximum wind ${Math.round(storm.maxWindKmh)} km/h` })}
            </li>
          ))}
        </ul>
      )}
      <span style={{ color: 'var(--sea-quiet)' }}>{source}</span>
    </div>
  );
}
