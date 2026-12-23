/** Loads each source of the port page on its own: a slow one never holds back the others. */
import { useEffect, useState } from 'react';
import { fetchJsonWithin } from '../../data/fetchJsonWithin';
import { portBox } from '../../world/data/portShape';
import {
  parseActivity,
  parseAgents,
  parseRequirements,
  parseSea,
  parseStraits,
  parseWarnings,
  shipsInFront,
  type NearStrait,
  type PagePort,
  type PortActivity,
  type PortAgents,
  type PortEntry,
  type PortSea,
  type PortWarnings,
  type ShipsInFront,
} from './portLive';
import { fetchOffices, parseMappedOffices, parseWorking, type OfficeList, type Working } from './portAgents';
import { fetchAgentsNear, fetchPlaces, type NearAgent, type PlaceNear } from './portCoast';
import { fetchOpenSea, type OpenSea } from './openSea';
import type { Office } from '../../domain/agents/officeRules';

/** How long the page waits for one source before calling it unknown. */
const SOURCE_TIMEOUT_MS = 8000;
/** OpenStreetMap searches its offices on request, which takes longer. */
const MAP_TIMEOUT_MS = 20_000;
const AGENTS_NEARBY = 200;
const SHIPS_EVERY_MS = 60_000;

/** `undefined` while loading, `null` when the source did not answer. */
export type Part<T> = T | null | undefined;

export interface PortLive {
  readonly ships: Part<ShipsInFront>;
  readonly sea: Part<PortSea>;
  readonly entry: Part<PortEntry>;
  /** Company records and authorities. */
  readonly agents: Part<PortAgents>;
  /** Which agent handles which ship, from the port's own list. */
  readonly working: Part<Working>;
  readonly offices: Part<OfficeList>;
  readonly mapped: Part<readonly Office[]>;
  /** The named facilities on this coast. */
  readonly places: Part<readonly PlaceNear[]>;
  /** The ship agencies nearest to the port, enough of them to find the nearest one of each facility. */
  readonly nearby: Part<readonly NearAgent[]>;
  /** Read only when the forecast for the port itself has no waves. */
  readonly openSea: Part<OpenSea>;
  readonly activity: Part<PortActivity>;
  readonly straits: Part<readonly NearStrait[]>;
  readonly warnings: Part<PortWarnings>;
}

export const LOADING: PortLive = { ships: undefined, sea: undefined, entry: undefined, agents: undefined, working: undefined, offices: undefined, mapped: undefined, places: undefined, nearby: undefined, openSea: undefined, activity: undefined, straits: undefined, warnings: undefined };

const inBrowser = () => typeof fetch === 'function' && !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent));

export function usePortLive(port: PagePort | null, shipImo: string | null): PortLive {
  const [live, setLive] = useState<PortLive>(LOADING);
  const { unlocode, name, lat, lon } = port ?? { unlocode: '', name: '', lat: 0, lon: 0 };

  useEffect(() => {
    setLive(LOADING);
    if (!unlocode || !inBrowser()) return;
    const ctrl = new AbortController();
    const load = <K extends keyof PortLive>(key: K, url: string, read: (body: unknown) => PortLive[K], timeoutMs = SOURCE_TIMEOUT_MS) =>
      void fetchJsonWithin(url, timeoutMs, ctrl.signal).then((body) => put({ [key]: read(body) }));
    const put = (part: Partial<PortLive>) => {
      if (!ctrl.signal.aborted) setLive((prev) => ({ ...prev, ...part }));
    };

    const code = encodeURIComponent(unlocode);
    const imo = shipImo && /^\d{7}$/.test(shipImo) ? `imo=${shipImo}&` : '';
    load('entry', `/api/v1/port-entry/requirements?${imo}unlocode=${code}`, parseRequirements);
    void fetchJsonWithin(`/api/v1/sea-state?lat=${lat}&lon=${lon}&hours=36`, SOURCE_TIMEOUT_MS, ctrl.signal).then((body) => {
      const sea = parseSea(body);
      put({ sea });
      if (sea?.now.waveM == null) void fetchOpenSea({ lat, lon }).then((openSea) => put({ openSea }));
    });
    void fetchJsonWithin(`/api/v1/entities?unlocode=${code}&portName=${encodeURIComponent(name)}`, MAP_TIMEOUT_MS, ctrl.signal).then((body) => put({ agents: parseAgents(body), working: parseWorking(body) }));
    void fetchOffices({ unlocode, name, lat, lon, country: '' }, ctrl.signal).then((offices) => put({ offices }));
    void fetchPlaces({ lat, lon }).then((places) => put({ places }));
    void fetchAgentsNear({ lat, lon }, AGENTS_NEARBY).then((nearby) => put({ nearby }));
    load('mapped', `/api/v1/agencies?unlocode=${code}&geocode=0&limit=100`, parseMappedOffices, MAP_TIMEOUT_MS);
    load('activity', `/api/v1/ports/activity?unlocode=${code}`, parseActivity);
    load('straits', '/api/v1/traffic/chokepoints', parseStraits);
    load('warnings', `/api/v1/navwarnings?lat=${lat}&lon=${lon}&radiusNm=250`, parseWarnings);

    const box = portBox({ unlocode, lat, lon });
    const bbox = [box.west, box.south, box.east, box.north].map((v) => v.toFixed(2)).join();
    const loadShips = () => load('ships', `/api/v1/world/ships?bbox=${bbox}`, (body) => shipsInFront(body, box));
    loadShips();
    const timer = setInterval(() => {
      if (!document.hidden) loadShips();
    }, SHIPS_EVERY_MS);
    return () => {
      clearInterval(timer);
      ctrl.abort();
    };
  }, [unlocode, name, lat, lon, shipImo]);

  return live;
}
