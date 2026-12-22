import type { VesselHullCategory } from '../../contracts';
import { normalizeShipCategory } from '../portEntry/portEntryPrecheck';

/** Hull category for a ship type as registries write it ("container ship", "oil tanker"); null when it says nothing. */
export function vesselCategoryFromShipTypeText(text: string | null | undefined): VesselHullCategory | null {
  switch (normalizeShipCategory(text)) {
    case 'hsc':
      return 'catamaran_hsc';
    case 'passenger':
    case 'ro_ro_cargo':
      return 'monohull_ropax';
    case 'gas_carrier':
      return 'lng_carrier';
    case 'oil_tanker':
    case 'chemical_tanker':
    case 'tanker':
      return 'product_tanker';
    case 'container':
      return 'container_ulcv';
    case 'bulk_carrier':
    case 'general_cargo':
    case 'other_cargo':
    case 'offshore':
      return 'bulk_carrier';
    default:
      return null;
  }
}
