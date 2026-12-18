/**
 * Prompt 22.6: how complete a company's profile is, and what is missing, from what the company
 * itself entered (company fields, logo, ships, certificates kept on this device). Nothing is
 * guessed: a field counts only when it holds a value.
 */
export interface CompletenessInput {
  company: Record<string, unknown> | null;
  hasLogo: boolean;
  ships: Array<Record<string, unknown>>;
  /** IMO numbers that have at least one certificate entered. */
  imosWithCertificates: ReadonlySet<string>;
}

export type CompletenessGap =
  | { kind: 'company_field'; field: string }
  | { kind: 'logo' }
  | { kind: 'no_ships' }
  | { kind: 'ship_data'; count: number }
  | { kind: 'ship_certificates'; count: number };

export interface CompletenessResult {
  percent: number;
  done: number;
  total: number;
  gaps: CompletenessGap[];
}

/** Company fields that make the profile usable for agents, ports and partners. */
export const PROFILE_FIELDS = ['legal_name', 'country_iso2', 'city', 'address', 'home_port_unlocode', 'website', 'email', 'phone'] as const;
/** Ship fields that port entry, berth fit and the showcase depend on. */
export const SHIP_KEY_FIELDS = ['flag_iso2', 'ship_type', 'build_year', 'gross_tonnage', 'deadweight_t', 'loa_m', 'draft_m'] as const;

const filled = (v: unknown) => (typeof v === 'number' ? Number.isFinite(v) && v > 0 : typeof v === 'string' ? v.trim() !== '' : false);

export function computeProfileCompleteness(input: CompletenessInput): CompletenessResult {
  const gaps: CompletenessGap[] = [];
  let done = 0;
  let total = 0;

  for (const field of PROFILE_FIELDS) {
    total++;
    if (filled(input.company?.[field])) done++;
    else gaps.push({ kind: 'company_field', field });
  }
  total++;
  if (input.hasLogo) done++;
  else gaps.push({ kind: 'logo' });

  total++;
  if (input.ships.length > 0) done++;
  else gaps.push({ kind: 'no_ships' });

  let shipsMissingData = 0;
  let shipsMissingCerts = 0;
  for (const ship of input.ships) {
    total += 2;
    if (SHIP_KEY_FIELDS.every((f) => filled(ship[f]))) done++;
    else shipsMissingData++;
    if (input.imosWithCertificates.has(String(ship.imo ?? ''))) done++;
    else shipsMissingCerts++;
  }
  if (shipsMissingCerts > 0) gaps.push({ kind: 'ship_certificates', count: shipsMissingCerts });
  if (shipsMissingData > 0) gaps.push({ kind: 'ship_data', count: shipsMissingData });

  return { percent: total === 0 ? 0 : Math.round((done / total) * 100), done, total, gaps };
}
