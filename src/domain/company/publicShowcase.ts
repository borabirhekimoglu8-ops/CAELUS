/**
 * Prompt 27 (Part B.5 / 24.7): the public, verified fleet showcase of one company.
 *
 * Two filters, both required for a value to leave the company:
 *  1. the company marked the field public (company_public_pages.ship_fields);
 *  2. the value is verified: its field source is `official`, i.e. it was taken from the official
 *     IMO identity record for that ship, not typed in by hand.
 * Only fields that can come from the official record can be made public at all. A ship is shown
 * only when its name is official (the official record matched its IMO number). Hand-entered
 * values, notes, photos, members and contacts never appear. The page carries the date of the
 * newest change behind it.
 */
import { SHIP_FIELDS, type FieldSource } from './shipFields';

/** Ship fields that can be verified, so can be made public, in display order. */
export const PUBLIC_SHIP_FIELDS: readonly string[] = SHIP_FIELDS.filter((f) => Boolean(f.officialKey)).map((f) => f.key);

export const SHOWCASE_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

/** Matches `#/vitrin/<slug>` (the public page address); anything else is not the public showcase. */
export function readShowcaseSlugFromHash(hash: string): string | null {
  const m = /^#\/vitrin\/([a-z0-9-]{3,40})\/?$/.exec(hash);
  return m && isValidShowcaseSlug(m[1]) ? m[1] : null;
}

export function isValidShowcaseSlug(raw: unknown): raw is string {
  return typeof raw === 'string' && SHOWCASE_SLUG_RE.test(raw) && !raw.includes('--');
}

/** Turns a company name into a slug suggestion ("Ege Denizcilik A.Ş." -> "ege-denizcilik-a-s"). */
export function suggestShowcaseSlug(name: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  const base = name
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return base.length >= 3 ? base : '';
}

export interface ShowcaseShipRow {
  readonly imo: string;
  readonly status: string | null;
  readonly updated_at: string;
  readonly field_sources: Record<string, FieldSource | string>;
  readonly [key: string]: unknown;
}

export interface PublicShowcaseShip {
  readonly imo: string;
  /** Only public and verified fields, in PUBLIC_SHIP_FIELDS order. */
  readonly fields: Record<string, string | number>;
}

export interface PublicShowcaseFigures {
  readonly shipCount: number;
  readonly totalGrossTonnage: number | null;
  readonly grossTonnageKnownFor: number;
  readonly averageAgeYears: number | null;
  readonly ageKnownFor: number;
  readonly flags: Array<{ readonly iso2: string; readonly count: number }>;
  readonly shipTypes: Array<{ readonly name: string; readonly count: number }>;
}

export interface PublicShowcase {
  readonly companyName: string;
  readonly ships: PublicShowcaseShip[];
  readonly figures: PublicShowcaseFigures;
  readonly lastUpdatedUtc: string;
}

function isOfficial(row: ShowcaseShipRow, key: string): boolean {
  return row.field_sources?.[key] === 'official';
}

function present(v: unknown): v is string | number {
  if (typeof v === 'number') return Number.isFinite(v);
  return typeof v === 'string' && v.trim() !== '';
}

function tally(values: string[]): Array<{ name: string; count: number }> {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function buildPublicShowcase(
  companyName: string,
  rows: readonly ShowcaseShipRow[],
  publicFields: readonly string[],
  pageUpdatedUtc: string,
  currentYear: number
): PublicShowcase {
  const allowed = PUBLIC_SHIP_FIELDS.filter((k) => publicFields.includes(k));
  const shown = rows.filter((r) => r.status !== 'sold' && isOfficial(r, 'name') && present(r.name));
  const ships: PublicShowcaseShip[] = shown.map((r) => {
    const fields: Record<string, string | number> = {};
    // The name is what identifies the ship on the page, so a verified name is always shown.
    fields.name = String(r.name).trim();
    for (const k of allowed) {
      if (k === 'name') continue;
      const v = r[k];
      if (isOfficial(r, k) && present(v)) fields[k] = typeof v === 'string' ? v.trim() : v;
    }
    return { imo: r.imo, fields };
  });

  const gts = ships.map((s) => s.fields.gross_tonnage).filter((v): v is number => typeof v === 'number' && v > 0);
  const ages = ships
    .map((s) => s.fields.build_year)
    .filter((y): y is number => typeof y === 'number' && y <= currentYear)
    .map((y) => currentYear - y);
  const flags = tally(ships.map((s) => s.fields.flag_iso2).filter((v): v is string => typeof v === 'string').map((v) => v.toUpperCase()));
  const types = tally(ships.map((s) => s.fields.ship_type).filter((v): v is string => typeof v === 'string'));

  let last = pageUpdatedUtc;
  for (const r of shown) if (r.updated_at > last) last = r.updated_at;

  return {
    companyName,
    ships,
    figures: {
      shipCount: ships.length,
      totalGrossTonnage: gts.length ? gts.reduce((a, b) => a + b, 0) : null,
      grossTonnageKnownFor: gts.length,
      averageAgeYears: ages.length ? Math.round((ages.reduce((a, b) => a + b, 0) / ages.length) * 10) / 10 : null,
      ageKnownFor: ages.length,
      flags: flags.map(({ name, count }) => ({ iso2: name, count })),
      shipTypes: types,
    },
    lastUpdatedUtc: last,
  };
}
