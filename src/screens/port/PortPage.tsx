/**
 * The port page in the "living sea" design (docs/design-notes/liman-sayfasi.md): the port's own
 * water on top, one sentence written from the data, and unboxed sections below it.
 */
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { TrustDot } from '../../components/ui/TrustDot';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { AGENCY_PREFILL_COPY, requestAgencyPrefill } from '../../domain/marketplace/agencyRequestPrefill';
import { OBJECTS_COPY_BY_LOCALE } from '../../domain/objects/objectsCopy';
import type { CoastalPlace } from '../../domain/coast/coastalPlaces';
import { haversineNm } from '../../domain/math/geo';
import { lookupWpiPort } from '../../domain/ports/wpiIndex';
import { formatUserDepth, formatUserDistance, formatUserSpeed, formatUserTimestamp } from '../../domain/preferences/userRegionalPrefs';
import { useUserRegionalPrefs } from '../../domain/preferences/useUserRegionalPrefs';
import type { TrustEvidenceChain } from '../../domain/trust/trustModel';
import { hasShape } from '../../world/data/portShape';
import { fetchPorts, searchPorts } from '../../world/data/ports';
import type { StageShip } from '../../world/data/ships';
import { AGENT_COPY } from './agentCopy';
import { AgentList } from './AgentList';
import { COAST_COPY } from './coastCopy';
import { CoastList } from './CoastList';
import { Out, Phone, Rows } from './parts';
import { PlaceCard } from './PlaceCard';
import { mergeAgents, type PortAgent } from './portAgents';
import { AROUND_NM, agentsAtBerth, fetchAgentsNear, findPlaces, type NearAgent } from './portCoast';
import { PORT_COPY } from './portCopy';
import { portHeadline, seaTrend } from './portFacts';
import { dayLater, nearestStrait, type PagePort, type SeaHour } from './portLive';
import { SeaCurve } from './SeaCurve';
import type { PortLive } from './usePortLive';
import '../../styles/port-page.css';

const PortMap = lazy(() => import('./PortMap'));

type Wpi = Awaited<ReturnType<typeof lookupWpiPort>>;

/** On a phone the sections start closed, so that the port itself fits the first screen. */
const NARROW = '(max-width: 760px)';
const isNarrow = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(NARROW).matches);

const Section: React.FC<{ testId: string; title: string; evidence?: TrustEvidenceChain; source?: React.ReactNode; focused?: boolean; wide?: boolean; children: React.ReactNode }> = ({ testId, title, evidence, source, focused, wide, children }) => {
  const [open] = useState(() => wide || !isNarrow());
  return (
    <details className="port-section" data-testid={testId} data-focused={focused || undefined} data-wide={wide || undefined} open={open || focused}>
      <summary>{title}</summary>
      <div className="port-section-body">
        {children}
        {evidence && (
          <p className="port-source">
            <TrustDot evidence={evidence} showStaleInline={false} />
            <span>{source ?? evidence.sourceLabel}</span>
          </p>
        )}
      </div>
    </details>
  );
};

const Linked: React.FC<{ url: string | null; children: string }> = ({ url, children }) => (url ? <a href={url} target="_blank" rel="noreferrer noopener">{children}</a> : <>{children}</>);

/** The agent's ships that report a position off the port right now. */
const shipsOf = (agent: PortAgent | null, ships: readonly StageShip[]): readonly StageShip[] =>
  agent ? ships.filter((s) => agent.ships.some((a) => (a.mmsi && a.mmsi === s.mmsi) || (a.imo && a.imo === s.imo))) : [];

export interface PortPageProps {
  readonly port: PagePort | null;
  readonly live: PortLive;
  readonly shipImo: string | null;
  readonly focus: 'entry' | 'agents' | 'weather_now' | 'weather_tomorrow' | null;
  readonly onChoose: (port: PagePort) => void;
}

export const PortPage: React.FC<PortPageProps> = ({ port, live, shipImo, focus, onChoose }) => {
  const { locale } = useI18n();
  const { prefs } = useUserRegionalPrefs();
  const t = PORT_COPY[locale] ?? PORT_COPY.en;
  const ta = AGENT_COPY[locale] ?? AGENT_COPY.en;
  const tc = COAST_COPY[locale] ?? COAST_COPY.en;
  const old = OBJECTS_COPY_BY_LOCALE[locale] ?? OBJECTS_COPY_BY_LOCALE.en;
  const agency = AGENCY_PREFILL_COPY[locale] ?? AGENCY_PREFILL_COPY.en;
  const agencyOneClickOn = useMemo(() => readBrowserFeatureFlags().agency_one_click, []);
  const [ports, setPorts] = useState<readonly PagePort[]>([]);
  const [query, setQuery] = useState('');
  const [ship, setShip] = useState<StageShip | null>(null);
  const [agent, setAgent] = useState<PortAgent | null>(null);
  const [place, setPlace] = useState<CoastalPlace | null>(null);
  const [placeAgents, setPlaceAgents] = useState<readonly NearAgent[] | null | undefined>(undefined);
  const [foundPlaces, setFoundPlaces] = useState<readonly CoastalPlace[]>([]);
  /** A facility found by name opens the page of the port nearest to it, and then itself. */
  const comingPlace = useRef<CoastalPlace | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const [credit, setCredit] = useState<string | null>(null);
  const [wpi, setWpi] = useState<Wpi>(null);

  const drawn = !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent));
  useEffect(() => {
    if (!drawn) return;
    const ctrl = new AbortController();
    void fetchPorts(ctrl.signal).then((list) => {
      if (!ctrl.signal.aborted) setPorts(list);
    });
    return () => ctrl.abort();
  }, [drawn]);

  const unlocode = port?.unlocode ?? null;
  useEffect(() => {
    setShip(null);
    setAgent(null);
    setPlace(comingPlace.current);
    comingPlace.current = null;
    setWpi(null);
    if (!unlocode || !drawn) return;
    let alive = true;
    void lookupWpiPort(unlocode).then((r) => alive && setWpi(r)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [unlocode, drawn]);

  useEffect(() => {
    setPlaceAgents(undefined);
    if (!place) return;
    let alive = true;
    void fetchAgentsNear(place, 4).then((near) => alive && setPlaceAgents(near));
    return () => {
      alive = false;
    };
  }, [place]);

  useEffect(() => {
    setFoundPlaces([]);
    if (!drawn || query.trim().length < 3) return;
    let alive = true;
    const wait = setTimeout(() => void findPlaces(query, 6).then((list) => alive && setFoundPlaces(list)), 180);
    return () => {
      alive = false;
      clearTimeout(wait);
    };
  }, [query, drawn]);

  const found = useMemo(() => searchPorts(ports, query, 8), [ports, query]);
  const choose = useCallback((p: PagePort) => {
    setQuery('');
    onChoose(p);
  }, [onChoose]);
  const choosePlace = useCallback((p: CoastalPlace | null) => {
    setPlace(p);
    setAgent(null);
    setShip(null);
  }, []);
  const goToPlace = (p: CoastalPlace) => {
    setQuery('');
    const nearest = ports.reduce<{ port: PagePort | null; nm: number }>((best, q) => {
      const nm = haversineNm(p.lat, p.lon, q.lat, q.lon);
      return nm < best.nm ? { port: q, nm } : best;
    }, { port: null, nm: Infinity }).port;
    if (!nearest || nearest.unlocode === unlocode) return choosePlace(p);
    comingPlace.current = p;
    onChoose(nearest);
  };
  const quickPorts = useMemo<readonly PagePort[]>(
    () => (port && !VERIFIED_MARITIME_PORTS.some((p) => p.unlocode === port.unlocode) ? [port, ...VERIFIED_MARITIME_PORTS] : VERIFIED_MARITIME_PORTS),
    [port]
  );

  const count = (n: number) => n.toLocaleString(locale);
  const clock = (iso: string | null | undefined) => (iso ? formatUserTimestamp(iso, locale, prefs.timeZoneMode, port) : '—');
  const { ships, sea, entry, agents, working, offices, mapped, places, nearby, openSea, activity, straits, warnings } = live;
  const shown = ships && ship ? (ships.ships.find((s) => s.mmsi === ship.mmsi) ?? ship) : ship;
  const firms = useMemo(() => (port ? mergeAgents(port, working ?? null, offices?.offices ?? [], mapped ?? []) : []), [port, working, offices, mapped]);
  const chosenAgent = agent ? (firms.find((a) => a.id === agent.id) ?? agent) : null;
  const agentShips = useMemo(() => shipsOf(chosenAgent, ships?.ships ?? []), [chosenAgent, ships]);
  const workingAgents = firms.filter((a) => a.ships.length > 0).length;
  const officeAgents = firms.filter((a) => a.role === 'agent' && a.lat !== null).length;
  const chooseAgent = useCallback((a: PortAgent | null) => {
    setAgent(a);
    setShip(null);
    setPlace(null);
  }, []);
  const motion = useMemo(() => {
    const heightM = sea?.now.waveM ?? openSea?.heightM ?? null;
    const fromDeg = sea?.now.waveFrom ?? sea?.now.windFrom ?? null;
    return heightM === null || fromDeg === null ? null : { heightM, fromDeg, periodS: sea?.now.wavePeriodS ?? null };
  }, [sea, openSea]);
  const strait = port && straits ? nearestStrait(straits, port) : null;
  const tomorrow = dayLater(sea ?? null);
  const seaWords = (waveM: number | null, windKn: number | null) => `${formatUserDepth(waveM, prefs)} · ${formatUserSpeed(windKn, prefs)}`;
  const hourWords = (h: SeaHour | null | undefined) =>
    [seaWords(h?.waveM ?? null, h?.windKn ?? null), h?.visibilityNm != null ? formatUserDistance(h.visibilityNm, prefs) : null].filter(Boolean).join(' · ');
  const orUnknown = (value: string | null | undefined, part: unknown) => value || (part === undefined ? t.loading : old.unknownText);
  const evidence = (part: unknown, at: string | null | undefined, rest: Pick<TrustEvidenceChain, 'sourceLabel' | 'sourceUrl' | 'method'> & Partial<TrustEvidenceChain>): TrustEvidenceChain => ({
    observedUtc: at ?? null,
    confidencePct: null,
    sourceCount: part ? 1 : 0,
    officialSource: Boolean(part),
    isUnknown: !part,
    ...rest,
  });

  const numbers: ReadonlyArray<{ id: string; label: string; value: string; note: string }> = [
    { id: 'ships', label: t.ships, value: ships ? count(ships.ships.length) : '—', note: ships?.partial ? t.partial : ships?.unknownSpeed ? t.speedUnknown(ships.unknownSpeed) : t.shipsNote },
    { id: 'wave', label: t.wave, value: formatUserDepth(sea?.now.waveM ?? openSea?.heightM, prefs), note: sea?.now.waveM == null && openSea ? tc.openSea(`${Math.round(prefs.distance === 'km' ? openSea.nm * 1.852 : openSea.nm)} ${prefs.distance === 'km' ? 'km' : 'nm'}`) : t.now },
    { id: 'wind', label: t.wind, value: formatUserSpeed(sea?.now.windKn, prefs), note: t.now },
    { id: 'warnings', label: t.warnings, value: warnings ? count(warnings.count) : '—', note: warnings?.partial ? t.partial : prefs.distance === 'km' ? `463 km ${t.within}` : `250 nm ${t.within}` },
    { id: 'agents', label: ta.number, value: workingAgents || officeAgents ? count(workingAgents || officeAgents) : '—', note: workingAgents ? ta.numberWorking : ta.numberOffices },
    { id: 'places', label: tc.number, value: places ? count(places.length) : '—', note: prefs.distance === 'km' ? `${formatUserDistance(AROUND_NM, prefs)} ${t.within}` : tc.numberNote },
    // What a port asks for depends on the ship, so without one there is no number to show.
    ...(shipImo ? [{ id: 'papers', label: t.papers, value: entry?.required != null ? count(entry.required) : '—', note: `IMO ${shipImo}` }] : []),
  ];

  const headline = !port
    ? ports.length > 0
      ? t.worldTitle(count(ports.length))
      : t.searchLabel
    : ships === undefined
      ? t.loading
      : portHeadline(locale, { ships, trend: seaTrend(sea ?? null) });

  return (
    <div className="port-page" data-testid="canonical-port-page" data-port-unlocode={port?.unlocode ?? ''} data-focus-section={focus || 'overview'}>
      <div className="port-stage" ref={stage} data-world={!port || undefined}>
        {drawn && (
          <Suspense fallback={null}>
            <PortMap
              port={port}
              ports={ports}
              ships={ships?.ships ?? []}
              warnings={warnings?.items ?? []}
              offices={firms}
              chosenAgent={chosenAgent}
              chosenMmsi={shown ? [shown.mmsi] : agentShips.map((s) => s.mmsi)}
              onPickPort={choose}
              motion={motion}
              places={places}
              place={place}
              placeAgents={placeAgents ?? []}
              onPickPlace={choosePlace}
              unnamed={tc.unnamed}
              onPickShip={(s) => {
                setShip(s);
                setAgent(null);
                setPlace(null);
              }}
              onPickAgent={chooseAgent}
              onCredit={setCredit}
              words={t.map}
            />
          </Suspense>
        )}

        <div className="port-words">
          <div className="port-find">
            <input
              type="search"
              data-testid="port-search-input"
              aria-label={t.searchLabel}
              placeholder={t.searchHint}
              value={query}
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && found[0]) choose(found[0]);
                else if (e.key === 'Enter' && foundPlaces[0]) goToPlace(foundPlaces[0]);
                if (e.key === 'Escape') setQuery('');
              }}
            />
            <select
              id="canonical-port-selector"
              data-testid="canonical-port-selector"
              aria-label={old.portSelectLabel}
              value={port?.unlocode ?? ''}
              onChange={(e) => {
                const next = quickPorts.find((p) => p.unlocode === e.target.value);
                if (next) choose(next);
              }}
            >
              {!port && <option value="">{old.portChooseOption}</option>}
              {quickPorts.map((p) => <option key={p.unlocode} value={p.unlocode}>{`${p.name} (${p.unlocode})`}</option>)}
            </select>
            {query.trim().length > 1 && (
              <ul className="port-found" data-testid="port-search-results">
                {found.length === 0 && foundPlaces.length === 0 && <li>{t.searchNone}</li>}
                {found.map((p) => (
                  <li key={p.unlocode}>
                    <button type="button" onClick={() => choose(p)}>
                      {p.name}
                      <span>{`${p.country} · ${p.unlocode}`}</span>
                    </button>
                  </li>
                ))}
                {foundPlaces.length > 0 && <li className="port-found-head">{tc.inWorld}</li>}
                {foundPlaces.map((p) => (
                  <li key={`${p.name}-${p.lat}-${p.lon}`}>
                    <button type="button" data-testid="place-result" onClick={() => goToPlace(p)}>
                      {p.name}
                      <span>{tc.kind[p.kind]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {port && <p className="port-name">{`${port.name} · ${port.country} · ${port.unlocode}`}</p>}
          <h1 data-testid="port-headline">{headline}</h1>
          {!port && <p className="port-quiet">{t.worldHint}</p>}
          {port && (
            <dl className="port-numbers">
              {numbers.map((n) => (
                <div key={n.id} data-testid={`port-number-${n.id}`}>
                  <dt>{n.label}</dt>
                  <dd>
                    <strong>{n.value}</strong>
                    <span>{n.note}</span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {port && agencyOneClickOn && (
            <button
              type="button"
              data-testid="port-agency-request-btn"
              className="port-act"
              aria-label={agency.buttonAria}
              title={agency.buttonAria}
              onClick={() => requestAgencyPrefill({ unlocode: port.unlocode, shipImo })}
            >
              {agency.buttonLabel}
            </button>
          )}
        </div>

        {shown && (
          <p className="port-ship" data-testid="port-ship-line" role="status">
            <strong>{shown.name}</strong>
            <span>{shown.sogKn === null ? t.shipKnots : formatUserSpeed(shown.sogKn, prefs)}</span>
            {shown.destination && <span>{`→ ${shown.destination}`}</span>}
            <span>{clock(shown.reportedAt)}</span>
            <button type="button" aria-label={t.close} onClick={() => setShip(null)}>×</button>
          </p>
        )}
        {chosenAgent && (
          <p className="port-ship" data-testid="port-agent-line" role="status">
            <strong>{chosenAgent.name}</strong>
            <span>{ta.showing(agentShips.length, chosenAgent.ships.length)}</span>
            {chosenAgent.tel && <Phone number={chosenAgent.tel} />}
            <button type="button" aria-label={t.close} onClick={() => setAgent(null)}>×</button>
          </p>
        )}
        {place && port && (
          <PlaceCard
            locale={locale}
            country={port.country}
            place={place}
            fromPort={tc.fromPort(formatUserDistance(haversineNm(place.lat, place.lon, port.lat, port.lon), prefs), port.name)}
            near={placeAgents}
            atBerth={agentsAtBerth(place, firms)}
            loadingText={t.loading}
            closeText={t.close}
            distance={(nm) => formatUserDistance(nm, prefs)}
            onClose={() => setPlace(null)}
          />
        )}
        <p className="port-credit">
          {['Natural Earth · UN/LOCODE', credit, port && !hasShape(port.unlocode) ? t.rings : null, sea?.now.waveM == null ? openSea?.source : null, ships?.newest ? `AIS ${clock(ships.newest)}` : null].filter(Boolean).join(' · ')}
        </p>
      </div>

      {port && (
        <div className="port-sections">
          <Section
            testId="port-weather-tomorrow-card"
            title={t.seaTitle}
            focused={focus === 'weather_now' || focus === 'weather_tomorrow'}
            evidence={evidence(sea, sea?.at, { sourceLabel: sea?.source ?? 'CAELUS', sourceUrl: '/api/v1/sea-state', method: old.methodWeatherModel })}
          >
            {sea ? <SeaCurve sea={sea} label={t.seaTitle} clock={clock} say={seaWords} /> : <p className="port-quiet">{sea === undefined ? t.loading : t.seaNone}</p>}
            <dl className="port-facts">
              <div><dt>{old.portWeatherNowLabel}</dt><dd>{hourWords(sea?.now)}</dd></div>
              <div><dt>{old.portWeatherTomorrowLabel}</dt><dd>{hourWords(tomorrow)}</dd></div>
              <div><dt>{old.portTideLabel}</dt><dd>{wpi?.record.tideRangeM != null ? formatUserDepth(wpi.record.tideRangeM, prefs) : old.unknownText}</dd></div>
            </dl>
            {sea?.at && <p className="port-quiet" data-testid="sefer-last-observed-tz">{clock(sea.at)}</p>}
          </Section>

          <Section
            testId="port-agents-card"
            title={ta.title}
            wide
            focused={focus === 'agents'}
            evidence={evidence(working?.published || offices || agents, working?.at ?? agents?.at, {
              sourceLabel: 'Overture Maps',
              sourceUrl: working?.url ?? '/api/v1/entities',
              method: ta.note,
              officialSource: Boolean(working?.published),
            })}
            source={
              <>
                {working?.credit && (
                  <>
                    {ta.sourceShips}: <Linked url={working.credit.url}>{working.credit.name}</Linked>
                    {working.credit.licence && <> (<Linked url={working.credit.licenceUrl}>{working.credit.licence}</Linked>)</>}
                    {(offices || agents) && ' · '}
                  </>
                )}
                {[working?.published && !working.credit ? ta.sourceShips : null, offices ? ta.sourceOffices(offices.release) : null, agents ? 'GLEIF · FONASBA' : null].filter(Boolean).join(' · ') || (working?.credit ? null : old.unknownText)}
              </>
            }
          >
            <AgentList
              key={port.unlocode}
              locale={locale}
              agents={firms}
              working={working}
              officesUnknown={!offices}
              loading={working === undefined || offices === undefined}
              loadingText={t.loading}
              unknownText={old.unknownText}
              chosenId={chosenAgent?.id ?? null}
              onChoose={(a) => {
                chooseAgent(a);
                stage.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              distance={(nm) => formatUserDistance(nm, prefs)}
              day={(iso) => new Date(iso).toLocaleDateString(locale, { timeZone: 'UTC' })}
              records={
                <>
                  <p className="port-lead">
                    {!agents ? orUnknown(null, agents) : agents.agents.length === 0 ? old.portAgentsNone : t.agentsNote(agents.agents.length, agents.verified)}
                  </p>
                  {agents && (
                    <Rows
                      items={[...agents.authorities, ...agents.agents]}
                      first={6}
                      more={t.allRecords(agents.authorities.length + agents.agents.length)}
                      row={(a) => (
                        <li key={a.id}>
                          <Out to={a} />
                          {a.verified && <span>{t.verified}</span>}
                        </li>
                      )}
                    />
                  )}
                </>
              }
            />
          </Section>

          <Section
            testId="port-coast-card"
            title={tc.title}
            wide
            evidence={evidence(places, offices ? `${offices.release.slice(0, 10)}T00:00:00Z` : null, { sourceLabel: 'Overture Maps', sourceUrl: 'https://docs.overturemaps.org/guides/base/', method: tc.note, officialSource: false })}
            source={places ? '© OpenStreetMap, Overture Maps' : old.unknownText}
          >
            {places ? (
              <CoastList
                key={port.unlocode}
                locale={locale}
                country={port.country}
                places={places}
                offices={nearby ?? []}
                chosen={place}
                onChoose={(p) => {
                  choosePlace(p);
                  stage.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                distance={(nm) => formatUserDistance(nm, prefs)}
              />
            ) : (
              <p className="port-lead">{orUnknown(null, places)}</p>
            )}
          </Section>

          <Section
            testId="port-entry-req-card"
            title={t.entryTitle}
            focused={focus === 'entry'}
            evidence={evidence(entry, entry?.at, { sourceLabel: 'IMO', sourceUrl: '/api/v1/port-entry/requirements', method: old.methodOfficialPort })}
          >
            <p className="port-lead">
              {entry?.required != null ? old.portReqSummary(entry.required, entry.conditional ?? 0) : `${t.papers}: ${shipImo ? orUnknown(null, entry) : t.papersNeedShip}`}
            </p>
            <dl className="port-facts">
              <div><dt>{old.portAuthorityLabel}</dt><dd>{entry?.authority ? <Out to={entry.authority} /> : orUnknown(null, entry)}</dd></div>
              <div><dt>{old.portPscLabel}</dt><dd>{entry?.psc ? <Out to={entry.psc} /> : orUnknown(null, entry)}</dd></div>
            </dl>
            {entry && (
              <Rows
                items={entry.documents.filter((d) => d.status === 'required' || d.status === 'conditional')}
                first={5}
                more={t.allPapers(entry.documents.filter((d) => d.status === 'required' || d.status === 'conditional').length)}
                row={(d) => (
                  <li key={d.id}>
                    <Out to={{ name: locale === 'tr' ? d.title.tr : d.title.en, url: d.url }} />
                    <span>{[d.status === 'conditional' ? t.conditional : null, d.basis].filter(Boolean).join(' · ')}</span>
                  </li>
                )}
              />
            )}
          </Section>

          <Section
            testId="port-warnings-card"
            title={old.portWarningsTitle}
            evidence={evidence(warnings, warnings?.at, { sourceLabel: 'NAVAREA', sourceUrl: '/api/v1/navwarnings', method: old.methodNavarea })}
          >
            <p className="port-lead">
              {!warnings ? orUnknown(null, warnings) : warnings.count > 0 ? old.portWarningsCount(warnings.count) : warnings.partial ? old.portWarningsNone : t.warningsNone}
            </p>
            {warnings?.partial && <p className="port-quiet">{t.warningsPartial}</p>}
            {warnings && (
              <Rows
                items={warnings.items}
                first={3}
                more={t.allWarnings(warnings.items.length)}
                row={(w) => (
                  <li key={w.id}>
                    <Out to={{ name: w.title, url: w.url }} />
                    {w.body && <p lang="en">{w.body}</p>}
                  </li>
                )}
              />
            )}
          </Section>

          <Section
            testId="port-activity-card"
            title={old.portActivityTitle}
            evidence={evidence(activity?.covered || strait, activity?.at, { sourceLabel: 'IMF PortWatch', sourceUrl: '/api/v1/ports/activity', method: old.methodPortWatch, isEstimate: true })}
          >
            <dl className="port-facts">
              <div>
                <dt>{t.traffic}</dt>
                <dd>
                  {activity?.covered && activity.calls7d !== null
                    ? `${t.perDay(activity.calls7d.toFixed(1))} (7 d) · ${activity.calls30d === null ? '—' : activity.calls30d.toFixed(1)} (30 d)`
                    : activity ? old.portActivityNotCovered : orUnknown(null, activity)}
                </dd>
              </div>
              <div>
                <dt>{old.portChokepointLabel}</dt>
                <dd>{strait ? `${strait.name} · ${formatUserDistance(strait.nm, prefs)}${strait.daily === null ? '' : ` · ${t.perDay(strait.daily.toFixed(0))}`}` : orUnknown(null, straits)}</dd>
              </div>
            </dl>
          </Section>

          <Section
            testId="port-facts-card"
            title={t.factsTitle}
            evidence={evidence(wpi, wpi ? `${wpi.editionDate}T00:00:00Z` : null, { sourceLabel: wpi?.attribution ?? 'WPI (NGA)', sourceUrl: wpi?.sourceUrl ?? null, method: 'World Port Index, Pub. 150' })}
          >
            <dl className="port-facts">
              <div><dt>{port.unlocode}</dt><dd>{`${port.lat.toFixed(3)}°, ${port.lon.toFixed(3)}°`}</dd></div>
              <div><dt>{t.channel}</dt><dd>{wpi?.record.channelDepth?.rangeM ?? old.unknownText}</dd></div>
              <div><dt>{t.quay}</dt><dd>{wpi?.record.cargoPierDepth?.rangeM ?? old.unknownText}</dd></div>
              <div><dt>{t.pilot}</dt><dd>{wpi?.record.pilotageCompulsory == null ? old.unknownText : wpi.record.pilotageCompulsory ? t.pilotMust : t.pilotMay}</dd></div>
              <div><dt>{t.tugs}</dt><dd>{wpi?.record.tugAssist ? t.yes : old.unknownText}</dd></div>
            </dl>
          </Section>
        </div>
      )}
    </div>
  );
};
