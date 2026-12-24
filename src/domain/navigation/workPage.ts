/**
 * Work screens that have been redrawn as a page of their own on the horizon design (K1b step 4, K5).
 * With the horizon frame on they open here, at `#/work/<id>`, instead of in a drawer over the passage
 * map, so they need no route and Back works. A screen joins the list with its own PR.
 */
import type { WorkScreenId } from './workScreens';

export const WORK_PAGES = ['correspondence', 'deck_logbook', 'autonomous_wave2', 'local_vault', 'gauges', 'market_watch'] as const satisfies readonly WorkScreenId[];
export type WorkPageId = (typeof WORK_PAGES)[number];

export const isWorkPage = (id: unknown): id is WorkPageId => (WORK_PAGES as readonly unknown[]).includes(id);

export const workPageHash = (id: WorkPageId) => `#/work/${id}`;

export function readWorkPage(hash: string): WorkPageId | null {
  const id = /^#\/work\/([a-z_0-9]+)\/?(?:\?|$)/.exec(hash)?.[1];
  return isWorkPage(id) ? id : null;
}
