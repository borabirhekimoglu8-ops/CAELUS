/**
 * Work screens that have been redrawn as a page of their own on the horizon design (K1b step 4, K5).
 * With the horizon frame on they open here, at `#/work/<id>`, instead of in a drawer over the passage
 * map, so they need no route and Back works. A screen joins the list with its own PR.
 */
import type { WorkScreenId } from './workScreens';

export const WORK_PAGES = ['correspondence', 'deck_logbook', 'autonomous_wave2', 'local_vault', 'gauges', 'market_watch', 'settings', 'marketplace', 'company_team', 'voyage_start', 'class_fleet', 'crew_stcw'] as const satisfies readonly WorkScreenId[];
export type WorkPageId = (typeof WORK_PAGES)[number];

const isWorkPage = (id: unknown): id is WorkPageId => (WORK_PAGES as readonly unknown[]).includes(id);

/** Pages the owner has not approved yet: they open only with the flag `horizon_next`, the old screen otherwise. */
const UNSEEN_PAGES: readonly WorkPageId[] = ['gauges', 'market_watch', 'settings', 'marketplace', 'company_team', 'voyage_start', 'class_fleet', 'crew_stcw'];

/** Whether a screen opens as its redrawn page here. */
export const opensAsPage = (id: unknown, next: boolean): id is WorkPageId => isWorkPage(id) && (next || !UNSEEN_PAGES.includes(id));

export const workPageHash = (id: WorkPageId) => `#/work/${id}`;

export function readWorkPage(hash: string, next = false): WorkPageId | null {
  const id = /^#\/work\/([a-z_0-9]+)\/?(?:\?|$)/.exec(hash)?.[1];
  return opensAsPage(id, next) ? id : null;
}
