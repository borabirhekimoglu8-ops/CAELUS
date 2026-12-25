/**
 * Work screens that have been redrawn as a page of their own on the horizon design (K1b step 4, K5).
 * With the horizon frame on they open here, at `#/work/<id>`, instead of in a drawer over the passage
 * map, so they need no route and Back works. A screen joins the list with its own PR.
 */
import type { ModuleId } from '../../platform/types';
import type { WorkScreenId } from './workScreens';

/** Modules of the old drawers shown as a page with all their screens (`ModulePage`). */
const MODULE_PAGES = ['class_fleet', 'emergency_cards', 'operations_ports', 'port_dossier', 'suppliers_legal', 'season_calendar', 'finance_cash', 'fleet_investment', 'network_strategy', 'commercial_class', 'route_safety', 'agents_competitors', 'executive_report', 'notebook'] as const satisfies readonly (WorkScreenId & ModuleId)[];
export type ModulePageId = (typeof MODULE_PAGES)[number];
export const isModulePage = (id: WorkPageId): id is ModulePageId => (MODULE_PAGES as readonly WorkPageId[]).includes(id);

export const WORK_PAGES = ['correspondence', 'deck_logbook', 'autonomous_wave2', 'local_vault', 'gauges', 'market_watch', 'settings', 'marketplace', 'company_team', 'voyage_start', 'crew_stcw', 'fuel_emissions', 'route_alternatives', 'compare', 'port_agents', 'worldmonitor', 'world', 'globe', 'data_status', 'verification', 'exports', 'field_mode', 'guided_demo', 'how_it_works', 'design_system', ...MODULE_PAGES] as const satisfies readonly WorkScreenId[];
export type WorkPageId = (typeof WORK_PAGES)[number];

const isWorkPage = (id: unknown): id is WorkPageId => (WORK_PAGES as readonly unknown[]).includes(id);

/** Pages the owner has not approved yet: they open only with the flag `horizon_next`, the old screen otherwise. */
const UNSEEN_PAGES: readonly WorkPageId[] = ['gauges', 'market_watch', 'settings', 'marketplace', 'company_team', 'voyage_start', 'crew_stcw', 'fuel_emissions', 'route_alternatives', 'compare', 'port_agents', 'worldmonitor', 'world', 'globe', 'data_status', 'verification', 'exports', 'field_mode', 'guided_demo', 'how_it_works', 'design_system', ...MODULE_PAGES];

/** Whether a screen opens as its redrawn page here. */
export const opensAsPage = (id: unknown, next: boolean): id is WorkPageId => isWorkPage(id) && (next || !UNSEEN_PAGES.includes(id));

export const workPageHash = (id: WorkPageId) => `#/work/${id}`;

export function readWorkPage(hash: string, next = false): WorkPageId | null {
  const id = /^#\/work\/([a-z_0-9]+)\/?(?:\?|$)/.exec(hash)?.[1];
  return opensAsPage(id, next) ? id : null;
}
