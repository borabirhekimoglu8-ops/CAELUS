/** Where a measured port comes from, how old it is, and what in it is not measured. */
import { getActiveLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { PortManifest } from '../port/pack';
import { Part } from './Part';

export function MeasuredNote({ port }: { port: PortManifest }) {
  const day = new Intl.DateTimeFormat(getActiveLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const flown = day.formatRange(new Date(port.measured[0]), new Date(port.measured[1]));
  return (
    <div data-testid="world-stage-measured">
      <span style={{ display: 'block' }}>
        {pickLocaleText({ tr: `Liman modeli: uçaktan lazer ölçümü ve fotoğraf, ${flown}.`, en: `Port model: airborne laser survey and photo, ${flown}.` })}
        <span style={{ display: 'block', color: 'var(--sea-quiet)' }}>{port.source}, {port.licence}</span>
      </span>
      <Part id="world-stage-measured-known" title={pickLocaleText({ tr: 'Neyi ölçtük, neyi tahmin ettik?', en: 'What is measured, what is estimated?' })}>
        <p style={{ margin: 0 }}>
          {pickLocaleText({
            tr: 'Ölçüldü: zeminin, binaların, konteynerlerin, vinçlerin ve ağaçların yeri ile yüksekliği, üstlerinin rengi. Tahmin: yan yüzlerin rengi, alttaki konteynerlerin rengi, vinç kirişlerinin ve yaprakların biçimi. Canlı değildir: konteynerler ve marinadaki tekneler o güne aittir. O gün rıhtımda duran gemiler çizilmedi; gemiler yalnızca canlı konumdan gelir.',
            en: 'Measured: where the ground, buildings, containers, cranes and trees are and how high they stand, and the colour of their tops. Estimated: the colour of sides and of lower containers, the shape of crane beams and leaves. Not live: containers and marina boats are those of that day. The ships that lay alongside are left out; ships come from live positions only.',
          })}
        </p>
      </Part>
    </div>
  );
}
