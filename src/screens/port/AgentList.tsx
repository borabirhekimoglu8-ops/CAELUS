/**
 * Who works at the port: first the agents with a ship on the port's own list, then every agency
 * office around it, small ones included. Each row says what it rests on and when it was last seen.
 */
import React, { useMemo, useState } from 'react';
import type { CaelusLocale } from '../../i18n';
import { AGENT_COPY } from './agentCopy';
import { filterAgents, type AgentView, type PortAgent, type Working } from './portAgents';
import { Rows } from './parts';

const SHIPS_NAMED = 3;
const FIRST_ROWS = 12;
type View = AgentView | 'records';

export interface AgentListProps {
  readonly locale: CaelusLocale;
  readonly agents: readonly PortAgent[];
  readonly working: Working | null | undefined;
  /** The office lists did not answer or are still on their way. */
  readonly officesUnknown: boolean;
  readonly loading: boolean;
  readonly loadingText: string;
  readonly unknownText: string;
  readonly chosenId: string | null;
  readonly onChoose: (agent: PortAgent) => void;
  readonly distance: (nm: number) => string;
  readonly day: (iso: string) => string;
  /** The authorities and the company registers, shown under their own heading. */
  readonly records: React.ReactNode;
}

export const AgentList: React.FC<AgentListProps> = ({ locale, agents, working, officesUnknown, loading, loadingText, unknownText, chosenId, onChoose, distance, day, records }) => {
  const t = AGENT_COPY[locale] ?? AGENT_COPY.en;
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<View | null>(null);
  const counts = useMemo(() => {
    const count = (view: AgentView) => filterAgents(agents, view, '').length;
    return { working: count('working'), agent: count('agent'), all: agents.length };
  }, [agents]);
  const view: View = picked ?? (counts.working > 0 ? 'working' : counts.agent > 0 || counts.all === 0 ? 'agent' : 'all');
  // A search looks everywhere, so that a firm is found whichever heading is open.
  const rows = view === 'records' ? [] : filterAgents(agents, query.trim() ? 'all' : view, query);
  const ships = agents.reduce((n, a) => n + a.ships.length, 0);
  const offices = agents.filter((a) => a.lat !== null);
  const officeAgents = offices.filter((a) => a.role === 'agent').length;

  return (
    <>
      <div className="agent-lead">
        {counts.working > 0 && <p className="port-lead">{t.leadWorking(counts.working, ships)}</p>}
        {offices.length > 0 && <p className="port-lead">{t.leadOffices(officeAgents, offices.length - officeAgents)}</p>}
        {agents.length === 0 && <p className="port-lead">{loading ? loadingText : officesUnknown ? unknownText : t.none}</p>}
        {working?.published === false && <p className="port-quiet">{t.leadNotPublished}</p>}
        {working === null && <p className="port-quiet">{t.leadSilent}</p>}
      </div>

      <div className="agent-bar">
        <div className="agent-views" role="group" aria-label={t.title}>
          {(['working', 'agent', 'all', 'records'] as const).map((v) =>
            v === 'working' && counts.working === 0 ? null : (
              <button key={v} type="button" data-testid={`agent-view-${v}`} aria-pressed={view === v} onClick={() => { setPicked(v); setQuery(''); }}>
                {t.views[v]}
                {v !== 'records' && <span>{counts[v].toLocaleString(locale)}</span>}
              </button>
            )
          )}
        </div>
        <input
          type="search"
          data-testid="agent-search"
          aria-label={t.searchLabel}
          placeholder={t.searchHint}
          value={query}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            if (view === 'records') setPicked('all');
          }}
        />
      </div>

      {view === 'records' ? (
        records
      ) : rows.length === 0 ? (
        agents.length > 0 && <p className="port-quiet">{t.noMatch}</p>
      ) : (
        <Rows
          key={`${view}-${query}`}
          className="agent-rows"
          items={rows}
          first={FIRST_ROWS}
          more={t.allRows(rows.length)}
          row={(a) => (
            <li key={a.id} data-testid="agent-row" data-chosen={a.id === chosenId || undefined}>
              <div className="agent-name">
                <strong>{a.name}</strong>
                {a.ships.length > 0 && <em>{t.ships(a.ships.length)}</em>}
              </div>
              {a.ships.length > 0 && (
                <p>
                  {a.ships.slice(0, SHIPS_NAMED).map((s) => s.name).join(', ')}
                  {a.ships.length > SHIPS_NAMED && ` ${t.more(a.ships.length - SHIPS_NAMED)}`}
                </p>
              )}
              {a.firms.length > 0 && <p>{`${t.worksFor}: ${a.firms.join(', ')}`}</p>}
              <p className="agent-facts">
                {[a.ships.length === 0 ? t.role[a.role] : null, a.nm === null ? t.noPlace : `${t.office} ${distance(a.nm)}`, a.seen ? t.seen(day(a.seen)) : null].filter(Boolean).join(' · ')}
              </p>
              {a.unsure && a.ships.length === 0 && <p className="agent-unsure">{t.unsure}</p>}
              <div className="agent-acts">
                {(a.lat !== null || a.ships.length > 0) && <button type="button" aria-label={t.showAria(a.name)} onClick={() => onChoose(a)}>{t.show}</button>}
                {a.tel && <a href={`tel:${a.tel.replace(/[^\d+]/g, '')}`}>{a.tel}</a>}
                {a.web && <a href={a.web} target="_blank" rel="noreferrer noopener">{a.web.replace(/^https?:\/\/(www\.)?/i, '').replace(/[/?#].*$/, '')}</a>}
              </div>
            </li>
          )}
        />
      )}
      {view !== 'records' && agents.length > 0 && <p className="port-quiet">{t.note}</p>}
    </>
  );
};
