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

/** How long the page waits for one source before calling it unknown. */
const SOURCE_TIMEOUT_MS = 8000;
const SHIPS_EVERY_MS = 60_000;

/** `undefined` while loading, `null` when the source did not answer. */
export type Part<T> = T | null | undefined;

export interface PortLive {
  readonly ships: Part<ShipsInFront>;
  readonly sea: Part<PortSea>;
  readonly entry: Part<PortEntry>;
  readonly agents: Part<PortAgents>;
  readonly activity: Part<PortActivity>;
  readonly straits: Part<readonly NearStrait[]>;
  readonly warnings: Part<PortWarnings>;
}

export const LOADING: PortLive = { ships: undefined, sea: undefined, entry: undefined, agents: undefined, activity: undefined, straits: undefined, warnings: undefined };

const inBrowser = () => typeof fetch === 'function' && !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent));

export function usePortLive(port: PagePort | null, shipImo: string | null): PortLive {
  const [live, setLive] = useState<PortLive>(LOADING);
  const { unlocode, name, lat, lon } = port ?? { unlocode: '', name: '', lat: 0, lon: 0 };

  useEffect(() => {
    setLive(LOADING);
    if (!unlocode || !inBrowser()) return;
    const ctrl = new AbortController();
    const load = <K extends keyof PortLive>(key: K, url: string, read: (body: unknown) => PortLive[K]) =>
      void fetchJsonWithin(url, SOURCE_TIMEOUT_MS, ctrl.signal).then((body) => {
        if (!ctrl.signal.aborted) setLive((prev) => ({ ...prev, [key]: read(body) }));
      });

    const code = encodeURIComponent(unlocode);
    const imo = shipImo && /^\d{7}$/.test(shipImo) ? `imo=${shipImo}&` : '';
    load('entry', `/api/v1/port-entry/requirements?${imo}unlocode=${code}`, parseRequirements);
    load('sea', `/api/v1/sea-state?lat=${lat}&lon=${lon}&hours=36`, parseSea);
    load('agents', `/api/v1/entities?unlocode=${code}&portName=${encodeURIComponent(name)}`, parseAgents);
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
