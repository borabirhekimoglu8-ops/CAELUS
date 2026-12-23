/** Every named facility on the port's coast, each with the ship agent nearest to it. */
import React, { useMemo, useState } from 'react';
import type { CaelusLocale } from '../../i18n';
import { foldFirm, type Office } from '../../domain/agents/officeRules';
import { nearestAgents, PLACE_KINDS, type CoastalPlace, type PlaceKind } from '../../domain/coast/coastalPlaces';
import { COAST_COPY } from './coastCopy';
import { Phone, Rows } from './parts';
import { abroad, type PlaceNear } from './portCoast';

const FIRST_ROWS = 12;

export interface CoastListProps {
  readonly locale: CaelusLocale;
  readonly country: string;
  readonly places: readonly PlaceNear[];
  /** Agencies near enough to be the nearest one of any of these places. */
  readonly offices: readonly Office[];
  readonly chosen: CoastalPlace | null;
  readonly onChoose: (place: CoastalPlace) => void;
  readonly distance: (nm: number) => string;
}

export const CoastList: React.FC<CoastListProps> = ({ locale, country, places, offices, chosen, onChoose, distance }) => {
  const t = COAST_COPY[locale] ?? COAST_COPY.en;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<PlaceKind | null>(null);
  const kinds = useMemo(() => PLACE_KINDS.map((k) => [k, places.filter((p) => p.kind === k).length] as const).filter(([, n]) => n > 0), [places]);
  const rows = useMemo(() => {
    const q = foldFirm(query);
    return places
      .filter((p) => (q ? foldFirm(`${p.name} ${p.operator ?? ''}`).includes(q) : !kind || p.kind === kind))
      .map((place) => ({ place, agent: nearestAgents(offices, place, 1)[0] ?? null }));
  }, [places, offices, query, kind]);

  return (
    <>
      <div className="agent-lead">
        <p className="port-lead">{places.length > 0 ? t.lead(places.length.toLocaleString(locale)) : t.none}</p>
        <p className="port-quiet">{t.hint}</p>
      </div>
      {places.length > 0 && (
        <div className="agent-bar">
          <div className="agent-views" role="group" aria-label={t.title}>
            {[[null, places.length] as const, ...kinds].map(([k, n]) => (
              <button key={k ?? 'all'} type="button" data-testid={`coast-kind-${k ?? 'all'}`} aria-pressed={!query && kind === k} onClick={() => { setKind(k); setQuery(''); }}>
                {k ? t.kinds[k] : t.all}
                <span>{n.toLocaleString(locale)}</span>
              </button>
            ))}
          </div>
          <input type="search" data-testid="coast-search" aria-label={t.searchLabel} placeholder={t.searchHint} value={query} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </div>
      )}
      {places.length > 0 && rows.length === 0 && <p className="port-quiet">{t.noMatch}</p>}
      <Rows
        key={`${kind}-${query}`}
        className="coast-rows"
        items={rows}
        first={FIRST_ROWS}
        more={t.allRows(rows.length)}
        row={({ place, agent }) => (
          <li key={`${place.name}-${place.lat}-${place.lon}`} data-testid="coast-row" data-chosen={(chosen?.name === place.name && chosen.lat === place.lat) || undefined}>
            <button type="button" aria-label={t.show(place.name)} onClick={() => onChoose(place)}>
              <strong>{place.name}</strong>
              <span>{[t.kind[place.kind], distance(place.nm)].join(' · ')}</span>
            </button>
            {agent && (
              <p>
                <span>{agent.name}</span>
                <em>{[distance(agent.nm), abroad(agent, country, locale)].filter(Boolean).join(' · ')}</em>
                {agent.tel && <Phone number={agent.tel} />}
              </p>
            )}
          </li>
        )}
      />
      {places.length > 0 && <p className="port-quiet">{t.note}</p>}
    </>
  );
};
