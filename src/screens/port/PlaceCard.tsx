/** One facility at the water, chosen on the map or in the list, with the ship agents nearest to it. */
import React from 'react';
import type { CaelusLocale } from '../../i18n';
import type { CoastalPlace } from '../../domain/coast/coastalPlaces';
import { COAST_COPY } from './coastCopy';
import { Phone } from './parts';
import { abroad, type agentsAtBerth, type NearAgent } from './portCoast';

export interface PlaceCardProps {
  readonly locale: CaelusLocale;
  readonly country: string;
  readonly place: CoastalPlace;
  readonly fromPort: string;
  /** `undefined` while the list is read, `null` when it did not answer. */
  readonly near: readonly NearAgent[] | null | undefined;
  readonly atBerth: ReturnType<typeof agentsAtBerth>;
  readonly loadingText: string;
  readonly closeText: string;
  readonly distance: (nm: number) => string;
  readonly onClose: () => void;
}

export const PlaceCard: React.FC<PlaceCardProps> = ({ locale, country, place, fromPort, near, atBerth, loadingText, closeText, distance, onClose }) => {
  const t = COAST_COPY[locale] ?? COAST_COPY.en;
  return (
    <aside className="port-place" data-testid="port-place-card" aria-label={place.name}>
      <header>
        <h2>{place.name}</h2>
        <button type="button" aria-label={closeText} onClick={onClose}>×</button>
      </header>
      <p>{[t.kind[place.kind], fromPort].join(' · ')}</p>
      {place.operator && <p>{`${t.operator}: ${place.operator}`}</p>}
      {place.tel && <p><Phone number={place.tel} /></p>}
      <h3>{t.nearest}</h3>
      {near === undefined && <p>{loadingText}</p>}
      {near === null && <p>{t.agentsUnknown}</p>}
      <ol>
        {atBerth.map(({ agent, ships }) => (
          <li key={agent.id} data-here>
            <strong>{agent.name}</strong>
            <span>{t.atBerth(ships.length)}</span>
            {agent.tel && <Phone number={agent.tel} />}
          </li>
        ))}
        {(near ?? []).map((a) => (
          <li key={a.id} data-testid="place-agent">
            <strong>{a.name}</strong>
            <span>{[distance(a.nm), abroad(a, country, locale)].filter(Boolean).join(' · ')}</span>
            {a.tel ? <Phone number={a.tel} /> : a.web ? <a href={a.web} target="_blank" rel="noreferrer noopener">{a.web.replace(/^https?:\/\/(www\.)?/i, '').replace(/[/?#].*$/, '')}</a> : null}
          </li>
        ))}
      </ol>
      <p className="port-place-note">{t.note}</p>
    </aside>
  );
};
