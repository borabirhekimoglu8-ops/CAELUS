/** The one search of the world screen (tek dünya Phase 5.1): screens, ships and ports. */
import { fold, searchPorts, type Port } from './ports';
import type { StageShip } from './ships';

export interface ScreenLink {
  readonly path: string;
  readonly label: string;
  /** Optional extra search terms (e.g. module codes, alternate language words). */
  readonly keywords?: string;
  /** Optional in-world quick action (e.g. switch light mode without leaving the map). */
  readonly action?: () => void;
}

export interface WorldHits {
  readonly screens: readonly ScreenLink[];
  readonly ships: readonly StageShip[];
  readonly ports: readonly Port[];
}

/** An empty query lists every screen, so that each is one keystroke and one tap away. */
export function searchWorld(
  query: string,
  from: { screens: readonly ScreenLink[]; ships: readonly StageShip[]; ports: readonly Port[] },
  limit = 8
): WorldHits {
  const q = fold(query);
  return {
    screens: from.screens.filter((s) => fold(s.label).includes(q) || (s.keywords ? fold(s.keywords).includes(q) : false)),
    ships: q.length < 2 ? [] : from.ships.filter((s) => s.mmsi.startsWith(q) || fold(s.name ?? '').includes(q)).slice(0, limit),
    ports: searchPorts(from.ports, query, limit),
  };
}
