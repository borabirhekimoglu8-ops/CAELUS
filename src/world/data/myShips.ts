/**
 * The signed-in company's ships, as far as the world needs them: name and the numbers that can
 * match a position report. Signed out, offline or without a company this is empty.
 */

import type { CompanyRole } from '../../domain/company/shipFields';

export interface MyShip {
  readonly name: string;
  readonly imo: string;
  readonly mmsi: string;
  /** Where the ship is stored, for its chat and tasks. */
  readonly id?: string;
  readonly companyId?: string;
  readonly role?: CompanyRole;
}

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

export async function fetchMyShips(): Promise<readonly MyShip[]> {
  try {
    const { companyApi } = await import('../../data/companyApi');
    const me = await companyApi.me();
    const company = me.user ? me.companies[0] : undefined;
    if (!company) return [];
    const { ships } = await companyApi.ships(company.id);
    return ships.map((s) => ({ name: text(s.name), imo: text(s.imo), mmsi: text(s.mmsi), id: s.id, companyId: company.id, role: company.role }));
  } catch {
    return [];
  }
}
