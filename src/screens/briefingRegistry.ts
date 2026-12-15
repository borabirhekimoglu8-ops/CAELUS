import type { BaseContext, BriefingItem } from '../platform/types';
import { commercialBriefingItems } from './commercial/board';
import { operationsBriefingItems } from './operations/briefing';
import { classFleetBriefingItems } from './classFleet/board';
import { suppliersBriefingItems } from './suppliersLegal/briefing';
import { wave1BriefingItems } from './financeCrewSeason/board';
import { executiveBriefingItems } from './executive/briefing';

const BRIEFING_COLLECTORS: ReadonlyArray<(ctx: BaseContext) => BriefingItem[]> = [
  commercialBriefingItems,
  operationsBriefingItems,
  classFleetBriefingItems,
  suppliersBriefingItems,
  wave1BriefingItems,
  executiveBriefingItems,
];

/**
 * Lightweight briefing aggregator with ZERO React screen imports so Home (`MorningBriefing`)
 * never evaluates the 930 kB screen registry during startup.
 */
export function collectBriefingItemsLight(ctx: BaseContext): BriefingItem[] {
  return BRIEFING_COLLECTORS.flatMap((fn) => fn(ctx));
}
