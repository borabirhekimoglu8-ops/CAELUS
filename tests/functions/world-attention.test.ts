import { describe, expect, it } from 'vitest';
import {
  TOP_42_PORTS,
  TOP_TRACKED_ROUTE_LEGS,
  chooseDailyCountries,
  findTopAttentionPort,
  findTrackedRouteLeg,
  loadAttentionScope,
} from '../../functions/api/v1/agents/_attention';
import type { D1DatabaseLike } from '../../functions/api/_shared';

const count = (items: readonly { country: string }[], country: string) => items.filter((p) => p.country === country).length;

/** Answers the two queries of `loadAttentionScope` with one company. */
const withCompany = (port: string, country: string) =>
  ({
    prepare: (sql: string) => ({
      all: async () => ({
        results: sql.includes('FROM companies') ? [{ home_port_unlocode: port, country_iso2: country }] : [],
      }),
    }),
  }) as unknown as D1DatabaseLike;

describe('background scan covers the world', () => {
  it('gives no country more than five of the 42 scanned ports, and only China that many', () => {
    expect(TOP_42_PORTS).toHaveLength(42);
    const crowded = [...new Set(TOP_42_PORTS.map((p) => p.country))].filter((c) => count(TOP_42_PORTS, c) > 3);
    expect(crowded).toEqual(['CN']);
    for (const code of ['LKCMB', 'INMUN', 'IDJKT', 'SAJED', 'VNSGN', 'TWKHH', 'THLCH']) {
      expect(TOP_42_PORTS.map((p) => p.unlocode)).toContain(code);
    }
  });

  it('spreads the scanned sea legs over different seas', () => {
    expect(TOP_TRACKED_ROUTE_LEGS).toHaveLength(6);
    expect(TOP_TRACKED_ROUTE_LEGS.filter((r) => /^(TR|GR)/.test(r.fromUnlocode)).length).toBeLessThanOrEqual(1);
  });

  it('still knows the ferry ports and legs it no longer scans by default', () => {
    expect(findTopAttentionPort('TRCES')?.name).toBe('Cesme');
    expect(findTrackedRouteLeg('GRJKH-TRCES')?.id).toBe('TRCES-GRJKH:leg1');
  });

  it('scans a ferry port and its leg when a company is based there', async () => {
    const scope = await loadAttentionScope(withCompany('TRCES', 'TR'));
    expect(scope.ports[0]).toMatchObject({ unlocode: 'TRCES', priority: 'company' });
    expect(scope.routes.find((r) => r.id === 'TRCES-GRJKH:leg1')?.priority).toBe('company');
  });

  it('reads the rules of company countries every day and of every other country in turn', async () => {
    const scope = await loadAttentionScope(withCompany('BRSSZ', 'BR'));
    const seen = new Set<string>();
    for (let day = 0; day < 40; day += 1) {
      const today = chooseDailyCountries(scope, 4, day);
      expect(today).toHaveLength(4);
      expect(today[0]).toBe('BR');
      today.forEach((c) => seen.add(c));
    }
    expect([...seen].sort()).toEqual([...scope.countries].sort());
    expect(seen.size).toBeGreaterThan(20);
  });
});
