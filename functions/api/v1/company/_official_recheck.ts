/**
 * The "official" mark on a ship field is the server's word, not the browser's.
 *
 * The ship form fills fields from the official record and says so in `field_sources`. The public
 * fleet page shows only fields with that mark, so on save the server fetches the record again and
 * keeps the mark only where the saved value is what the record says. Anything else, including a
 * record that could not be read just then, is stored as `manual`; the value itself is never changed.
 */
import type { VesselIdentityReply } from '../../../../src/contracts/vesselIdentity';
import { SHIP_FIELDS, validateShipInput, type FieldSource, type ShipFieldSpec } from '../../../../src/domain/company/shipFields';
import { lookupOfficialIdentity } from '../fleet/imo/[imo]/identity';

export type OfficialLookup = (imo: number) => Promise<VesselIdentityReply>;

type Values = Record<string, unknown>;

/** The record's value for one field, in the field's own unit and rounding; null when it has none. */
function recordValue(record: VesselIdentityReply, f: ShipFieldSpec): string | number | null {
  const raw = (record as unknown as Values)[f.officialKey ?? ''];
  if (raw === null || raw === undefined || raw === '') return null;
  const scaled = typeof raw === 'number' && f.officialScale ? raw * f.officialScale : raw;
  const v = validateShipInput({ [f.key]: scaled }, true);
  return v.ok ? (v.values[f.key] ?? null) : null;
}

function same(a: unknown, b: string | number | null): boolean {
  if (b === null || a === null || a === undefined) return false;
  return typeof b === 'number' ? Number(a) === b : String(a).trim().toLowerCase() === b.toLowerCase();
}

/**
 * Checks the `official` marks in `sources` against the record of `values.imo`. `trusted` is the row
 * as stored: a mark the server already confirmed for the same ship and value is not looked up again,
 * so an ordinary edit calls no outside service.
 */
export async function confirmOfficialSources(
  values: Values,
  sources: Record<string, FieldSource>,
  trusted: { values: Values; sources: Record<string, string> } | null,
  lookup: OfficialLookup = lookupOfficialIdentity
): Promise<Record<string, FieldSource>> {
  const known = trusted && String(trusted.values.imo) === String(values.imo) ? trusted : null;
  const out: Record<string, FieldSource> = { ...sources };
  const claimed: ShipFieldSpec[] = [];
  for (const key of Object.keys(out)) {
    if (out[key] !== 'official') continue;
    const f = SHIP_FIELDS.find((x) => x.key === key && x.officialKey);
    const value = values[key];
    if (!f || value === null || value === undefined) out[key] = 'manual';
    else if (!(known && known.sources[key] === 'official' && known.values[key] === value)) claimed.push(f);
  }
  if (claimed.length === 0) return out;
  const record = await lookup(Number(values.imo)).catch(() => null);
  for (const f of claimed) {
    if (!record || !same(values[f.key], recordValue(record, f))) out[f.key] = 'manual';
  }
  return out;
}
