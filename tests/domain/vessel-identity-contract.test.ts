import { describe, expect, it } from 'vitest';
import { SHIP_FIELDS } from '../../src/domain/company/shipFields';
import { VesselIdentityReplySchema } from '../../src/contracts/vesselIdentity';

// Prompt 18.2: every ship field that takes an official value names a field the identity reply has.
describe('vessel identity reply contract', () => {
  it('covers every officialKey the ship form reads', () => {
    const replyKeys = new Set(Object.keys(VesselIdentityReplySchema.shape));
    const missing = SHIP_FIELDS.filter((f) => f.officialKey && !replyKeys.has(f.officialKey)).map((f) => `${f.key}<-${f.officialKey}`);
    expect(missing).toEqual([]);
  });

  it('refuses a reply with a renamed field', () => {
    const base = {
      ok: true, imo: 9074729, found: true, name: 'EGE KARA', mmsi: 271000000, callSign: null, flagIso2: 'TR', flagName: null,
      builder: null, buildYear: 2006, grossTonnage: 950, shipClass: null, loaMm: 50500, beamMm: 11200, draftMm: null,
      sources: [{ id: 'wikidata', url: 'https://www.wikidata.org/wiki/Q1' }], fetchedAtUtc: '2026-12-20T00:00:00Z',
    };
    expect(VesselIdentityReplySchema.safeParse(base).success).toBe(true);
    const { loaMm, ...renamed } = base;
    expect(VesselIdentityReplySchema.safeParse({ ...renamed, lengthMm: loaMm }).success).toBe(false);
  });
});
