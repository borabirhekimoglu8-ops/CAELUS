/**
 * Prompt 22.3: the figures on a company's showcase, from the ships the company itself entered.
 * Nothing is estimated. A total counts only ships that hold the value, and says how many did,
 * so a fleet with one known deadweight never reads as the whole fleet's deadweight.
 */
export interface FleetShowcase {
  /** Ships still in the fleet (anything not marked sold). */
  shipCount: number;
  totalDwt: number | null;
  dwtKnownFor: number;
  averageAgeYears: number | null;
  ageKnownFor: number;
  /** Flag states, most ships first. */
  flags: Array<{ iso2: string; count: number }>;
  /** Ports of registry entered on the ships, most ships first. */
  registryPorts: Array<{ name: string; count: number }>;
  shipTypes: Array<{ name: string; count: number }>;
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

function tally(values: Array<string | null>): Array<{ name: string; count: number }> {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function computeFleetShowcase(ships: Array<Record<string, unknown>>, currentYear: number): FleetShowcase {
  const fleet = ships.filter((s) => s.status !== 'sold');
  const dwts = fleet.map((s) => num(s.deadweight_t)).filter((v): v is number => v !== null && v > 0);
  // A ship still being built has no age yet; leave it out of the average.
  const ages = fleet
    .filter((s) => s.status !== 'under_construction')
    .map((s) => num(s.build_year))
    .filter((y): y is number => y !== null && y <= currentYear)
    .map((y) => currentYear - y);
  return {
    shipCount: fleet.length,
    totalDwt: dwts.length ? dwts.reduce((a, b) => a + b, 0) : null,
    dwtKnownFor: dwts.length,
    averageAgeYears: ages.length ? Math.round((ages.reduce((a, b) => a + b, 0) / ages.length) * 10) / 10 : null,
    ageKnownFor: ages.length,
    flags: tally(fleet.map((s) => text(s.flag_iso2)?.toUpperCase() ?? null)).map(({ name, count }) => ({ iso2: name, count })),
    registryPorts: tally(fleet.map((s) => text(s.port_of_registry))),
    shipTypes: tally(fleet.map((s) => text(s.ship_type))),
  };
}
