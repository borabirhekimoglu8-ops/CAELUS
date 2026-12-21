import { describe, expect, it } from 'vitest';
import {
  PUBLIC_SHIP_FIELDS,
  buildPublicShowcase,
  isValidShowcaseSlug,
  readShowcaseSlugFromHash,
  suggestShowcaseSlug,
} from '../../src/domain/company/publicShowcase';

describe('public showcase rules (Prompt 27 B.5 / 24.7)', () => {
  it('only offers fields that can come from the official record', () => {
    expect(PUBLIC_SHIP_FIELDS).toEqual(['name', 'mmsi', 'call_sign', 'flag_iso2', 'ship_type', 'builder', 'build_year', 'loa_m', 'beam_m', 'draft_m', 'gross_tonnage']);
    expect(PUBLIC_SHIP_FIELDS).not.toContain('notes');
    expect(PUBLIC_SHIP_FIELDS).not.toContain('deadweight_t');
  });

  it('keeps public and official values only, skips sold and unverified ships, and dates the page by its newest change', () => {
    const s = buildPublicShowcase(
      'Ege',
      [
        { imo: '9074729', status: 'active', updated_at: '2026-12-20T10:00:00Z', name: 'A', build_year: 2006, gross_tonnage: 500, ship_type: 'Ro-Ro', field_sources: { name: 'official', build_year: 'official', gross_tonnage: 'manual', ship_type: 'official' } },
        { imo: '9176187', status: 'active', updated_at: '2026-12-21T09:00:00Z', name: 'B', build_year: 2016, field_sources: { name: 'official', build_year: 'official' } },
        { imo: '9100000', status: 'sold', updated_at: '2026-12-22T00:00:00Z', name: 'C', field_sources: { name: 'official' } },
        { imo: '9200000', status: 'active', updated_at: '2026-12-23T00:00:00Z', name: 'D', field_sources: { name: 'manual' } },
      ],
      ['build_year', 'gross_tonnage'],
      '2026-12-01T00:00:00Z',
      2026
    );
    expect(s.ships).toEqual([
      { imo: '9074729', fields: { name: 'A', build_year: 2006 } },
      { imo: '9176187', fields: { name: 'B', build_year: 2016 } },
    ]);
    expect(s.figures).toMatchObject({ shipCount: 2, totalGrossTonnage: null, averageAgeYears: 15, ageKnownFor: 2, shipTypes: [] });
    expect(s.lastUpdatedUtc).toBe('2026-12-21T09:00:00Z');
  });

  it('checks addresses and reads them from the hash', () => {
    expect(isValidShowcaseSlug('ege-denizcilik')).toBe(true);
    expect(isValidShowcaseSlug('ege--denizcilik')).toBe(false);
    expect(isValidShowcaseSlug('-ege')).toBe(false);
    expect(isValidShowcaseSlug('EGE')).toBe(false);
    expect(readShowcaseSlugFromHash('#/vitrin/ege-denizcilik')).toBe('ege-denizcilik');
    expect(readShowcaseSlugFromHash('#/fleet')).toBeNull();
    expect(suggestShowcaseSlug('Ege Denizcilik A.Ş.')).toBe('ege-denizcilik-a-s');
    expect(suggestShowcaseSlug('Çağ')).toBe('cag');
  });
});
