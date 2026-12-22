import type { VesselHullCategory } from '../../contracts';

// Kept free of the port-entry rule catalogue on purpose: the fleet vault is in the first bundle the
// browser loads, and the catalogue would push that bundle over its size limit.
const PATTERNS: ReadonlyArray<readonly [RegExp, VesselHullCategory]> = [
  [/\bhsc\b|high[- ]speed|catamaran/, 'catamaran_hsc'],
  [/passenger|cruise|ferry|ro-?pax|ro-?ro|vehicle/, 'monohull_ropax'],
  [/\blng\b|\blpg\b|\bgas\b/, 'lng_carrier'],
  [/tanker|crude|chemical|\boil\b/, 'product_tanker'],
  [/container/, 'container_ulcv'],
  [/bulk|cargo|offshore|supply/, 'bulk_carrier'],
];

/** Hull category for a ship type as registries write it ("container ship", "oil tanker"); null when it says nothing. */
export function vesselCategoryFromShipTypeText(text: string | null | undefined): VesselHullCategory | null {
  const s = (text ?? '').trim().toLowerCase();
  return PATTERNS.find(([re]) => re.test(s))?.[1] ?? null;
}
