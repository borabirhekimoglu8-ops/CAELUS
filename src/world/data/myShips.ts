/**
 * The signed-in company's ships, as far as the world needs them: name and the numbers that can
 * match a position report. Signed out, offline or without a company this is empty.
 */

export interface MyShip {
  readonly name: string;
  readonly imo: string;
  readonly mmsi: string;
}

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

export async function fetchMyShips(): Promise<readonly MyShip[]> {
  try {
    const { companyApi } = await import('../../data/companyApi');
    const me = await companyApi.me();
    const company = me.user ? me.companies[0] : undefined;
    if (!company) return [];
    const { ships } = await companyApi.ships(company.id);
    return ships.map((s) => ({ name: text(s.name), imo: text(s.imo), mmsi: text(s.mmsi) }));
  } catch {
    return [];
  }
}
