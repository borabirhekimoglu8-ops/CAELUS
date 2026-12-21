import { describe, expect, it } from 'vitest';
import {
  CreateSavedFilterBodySchema,
  MAX_SAVED_FILTERS_PER_USER,
  MAX_SAVED_FILTER_QUERY_BYTES,
  SavedFilterQuerySchema,
} from '../../src/contracts/savedFiltersApi';
import { SAVED_FILTERS_COPY } from '../../src/domain/filters/savedFiltersCopy';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

describe('Prompt 27 (Part A.3): Saved filters Zod contract & 4-locale copy', () => {
  it('accepts valid filter payload and trims filter name', () => {
    const parsed = CreateSavedFilterBodySchema.safeParse({
      screen: 'straits',
      name: '  Istanbul queue tankers  ',
      query: { straitId: 'istanbul', roleFilter: 'queue', query: 'tanker' },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe('Istanbul queue tankers');
      expect(parsed.data.screen).toBe('straits');
    }
  });

  it('rejects empty name, unknown screen, oversized query, and > 32 keys', () => {
    expect(
      CreateSavedFilterBodySchema.safeParse({ screen: 'straits', name: '   ', query: {} }).success
    ).toBe(false);
    expect(
      CreateSavedFilterBodySchema.safeParse({ screen: 'unknown', name: 'A', query: {} }).success
    ).toBe(false);

    const bigQuery: Record<string, string> = {};
    for (let i = 0; i < 20; i++) {
      bigQuery[`k${i}`] = 'x'.repeat(250);
    }
    expect(JSON.stringify(bigQuery).length).toBeGreaterThan(MAX_SAVED_FILTER_QUERY_BYTES);
    expect(SavedFilterQuerySchema.safeParse(bigQuery).success).toBe(false);

    const tooManyKeys: Record<string, string> = {};
    for (let i = 0; i < 35; i++) tooManyKeys[`k${i}`] = 'v';
    expect(SavedFilterQuerySchema.safeParse(tooManyKeys).success).toBe(false);
    expect(MAX_SAVED_FILTERS_PER_USER).toBe(20);
  });

  it('ships complete 4-locale copy with zero forbidden words', () => {
    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      for (const text of Object.values(SAVED_FILTERS_COPY[locale])) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(findForbiddenJargon(text)).toEqual([]);
      }
    }
  });
});
