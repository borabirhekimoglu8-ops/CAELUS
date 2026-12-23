import { describe, expect, it } from 'vitest';
import { parseStraits } from '../../src/world/data/straits';
import { ringWidth, straitRings } from '../../src/world/layers/straits';

const row = { portid: 'chokepoint1', latestDate: '2026-12-13', avg7d: 40, disruption: true, disruptionDirection: 'drop' };

describe('chokepoints', () => {
  it('lists all 24 with nothing known when the feed is down', () => {
    const straits = parseStraits({ ok: false, chokepoints: [] });
    expect(straits).toHaveLength(24);
    expect(straits.every((s) => s.daily === null && s.disruption === null)).toBe(true);
  });

  it('takes a count only when it has a day, and never turns a missing one into zero', () => {
    expect(parseStraits({ chokepoints: [row] })[0]).toMatchObject({ daily: 40, date: '2026-12-13', disruption: 'drop' });
    expect(parseStraits({ chokepoints: [{ ...row, latestDate: null }] })[0]).toMatchObject({ daily: null, disruption: null });
    expect(parseStraits({ chokepoints: [{ ...row, avg7d: null }] })[0]!.daily).toBeNull();
  });

  it('draws a thicker ring for more traffic and marks unknown ones', () => {
    expect(ringWidth(100)).toBeGreaterThan(ringWidth(10));
    const rings = straitRings(parseStraits({ chokepoints: [row] }));
    expect(rings.features[0]!.properties).toMatchObject({ known: true, disrupted: true });
    expect(rings.features[1]!.properties).toMatchObject({ known: false });
  });
});
