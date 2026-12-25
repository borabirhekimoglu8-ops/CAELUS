/**
 * Every screen of the app as one list, in the four groups of the horizon design's menu (K1b).
 * The menu, the search and the pinned and last-visited lists all read it, so a screen cannot be
 * in one and missing from another. Words live in `components/frame/frameCopy.ts`.
 */
import { K7_MENU_SURFACES, type K7SurfaceId, type PrimaryDomainId } from './menuModel';
import type { ModuleId } from '../../platform/types';

export type FramePlace = 'filo' | 'sefer' | 'cekirdek' | 'sirket';

/** Drawers of the passage screen without an M code. */
type ExtraDrawerId = 'deck_logbook' | 'correspondence' | 'autonomous_wave2';

export type WorkScreenId =
  | PrimaryDomainId
  | ModuleId
  | ExtraDrawerId
  | K7SurfaceId
  | 'world'
  | 'voyage_start'
  | 'port_agents'
  | 'route_alternatives'
  | 'fuel_emissions'
  | 'compare'
  | 'marketplace'
  | 'company_team'
  | 'gauges'
  | 'guided_demo'
  | 'how_it_works'
  | 'data_status'
  | 'field_mode'
  | 'verification'
  | 'exports'
  | 'design_system'
  | 'settings';

export interface WorkScreen {
  readonly id: WorkScreenId;
  /** Old module code: never shown, still found by the search. */
  readonly code?: string;
}

export interface WorkGroup {
  readonly place: FramePlace;
  readonly screens: readonly WorkScreen[];
}

export const WORK_GROUPS: readonly WorkGroup[] = [
  {
    place: 'filo',
    screens: [
      { id: 'fleet' },
      { id: 'class_fleet', code: 'M06' },
      { id: 'crew_stcw', code: 'M09' },
      { id: 'world' },
      { id: 'worldmonitor' },
    ],
  },
  {
    place: 'sefer',
    screens: [
      { id: 'voyage_start' },
      { id: 'globe' },
      { id: 'route_alternatives' },
      { id: 'fuel_emissions' },
      { id: 'compare' },
      { id: 'route_safety', code: 'M01' },
      { id: 'emergency_cards', code: 'M13' },
      { id: 'ports_authorities' },
      { id: 'port_agents' },
      { id: 'agents_competitors', code: 'M03' },
      { id: 'operations_ports', code: 'M04' },
      { id: 'manifests_commercial' },
      { id: 'marketplace' },
      { id: 'correspondence' },
      { id: 'deck_logbook' },
      { id: 'suppliers_legal', code: 'M07' },
      { id: 'port_dossier', code: 'M05' },
      { id: 'season_calendar', code: 'M10' },
      ...K7_MENU_SURFACES.filter((s) => s.heading === 'sefer').map((s) => ({ id: s.id, code: s.keywords })),
    ],
  },
  {
    place: 'sirket',
    screens: [
      { id: 'executive_finance' },
      { id: 'commercial_class', code: 'M02' },
      { id: 'finance_cash', code: 'M08' },
      { id: 'fleet_investment', code: 'M11' },
      { id: 'network_strategy', code: 'M12' },
      { id: 'executive_report', code: 'M15' },
      { id: 'market_watch' },
      { id: 'company_team' },
      { id: 'autonomous_wave2' },
      { id: 'local_vault' },
      { id: 'notebook', code: 'M14' },
      ...K7_MENU_SURFACES.filter((s) => s.heading === 'sirket').map((s) => ({ id: s.id, code: s.keywords })),
    ],
  },
  {
    place: 'cekirdek',
    screens: [
      { id: 'assistant' },
      { id: 'gauges' },
      { id: 'guided_demo' },
      { id: 'how_it_works' },
      { id: 'data_status' },
      { id: 'field_mode' },
      { id: 'verification' },
      { id: 'exports' },
      { id: 'design_system' },
    ],
  },
];

/** Settings stand among the menu's actions, not in a group, and are found by the search like any screen. */
export const WORK_SCREENS: readonly WorkScreen[] = [...WORK_GROUPS.flatMap((g) => g.screens), { id: 'settings' }];

const KNOWN = new Set<string>(WORK_SCREENS.map((s) => s.id));

export function isWorkScreenId(value: unknown): value is WorkScreenId {
  return typeof value === 'string' && KNOWN.has(value);
}

/** The place whose group holds a screen. */
export const placeOfScreen = (id: WorkScreenId): FramePlace | null =>
  WORK_GROUPS.find((g) => g.screens.some((s) => s.id === id))?.place ?? (id === 'settings' ? 'cekirdek' : null);

/** The place that is lit for a screen. The home sea belongs to none of the four: the emblem leads there. */
export function placeForDomain(domain: PrimaryDomainId, inPassage: boolean): FramePlace | null {
  if (inPassage) return 'sefer';
  switch (domain) {
    case 'globe':
      return null;
    case 'assistant':
      return 'cekirdek';
    case 'fleet':
    case 'worldmonitor':
      return 'filo';
    case 'ports_authorities':
    case 'manifests_commercial':
      return 'sefer';
    default:
      return 'sirket';
  }
}

const PINS_KEY = 'caelus_nav_favourites_v1';
const VISITED_KEY = 'caelus_nav_visited_v1';
export const MAX_PINS = 4;
const MAX_VISITED = 4;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function browserStore(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readIds(key: string, max: number, store: Store | null): WorkScreenId[] {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(key) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isWorkScreenId).slice(0, max) : [];
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: readonly WorkScreenId[], store: Store | null): void {
  try {
    store?.setItem(key, JSON.stringify(ids));
  } catch {
    // Storage full or closed: the list lives until the page closes.
  }
}

/** Pinned screens. Same key as the old rail's favourites, so what was pinned there stays pinned. */
export const readPins = (store: Store | null = browserStore()): WorkScreenId[] => readIds(PINS_KEY, MAX_PINS, store);

/** Pins or unpins; a fifth pin pushes out the oldest. */
export function togglePin(
  pins: readonly WorkScreenId[],
  id: WorkScreenId,
  store: Store | null = browserStore()
): WorkScreenId[] {
  const next = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id].slice(-MAX_PINS);
  writeIds(PINS_KEY, next, store);
  return next;
}

export const readVisited = (store: Store | null = browserStore()): WorkScreenId[] =>
  readIds(VISITED_KEY, MAX_VISITED, store);

export function recordVisited(
  visited: readonly WorkScreenId[],
  id: WorkScreenId,
  store: Store | null = browserStore()
): WorkScreenId[] {
  const next = [id, ...visited.filter((v) => v !== id)].slice(0, MAX_VISITED);
  writeIds(VISITED_KEY, next, store);
  return next;
}
