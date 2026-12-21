import { describe, expect, it } from 'vitest';
import { buildShipVoice } from '../../src/domain/shipVoice/shipVoice';
import type { ShipCertificate } from '../../src/domain/portEntry/certificateTracker';
import type { AisTrackPoint } from '../../src/contracts/aisHistory';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const cert = (id: string, kind: string, expiresOn: string | null): ShipCertificate => ({
  id, imo: '9074729', kind, customTitle: null, number: null, issuedBy: null, issuedOn: null, expiresOn, createdAtUtc: '2026-12-01T00:00:00Z',
});
const fix = (over: Partial<AisTrackPoint> = {}): AisTrackPoint => ({
  bucketUtc: '2026-12-21T09:30:00Z', observedUtc: '2026-12-21T09:34:00Z', lat: 40.8, lon: 29.3, sogKn: 12.4, cogDeg: 210, navStatus: 0, source: 'openwaters', ...over,
} as AisTrackPoint);

describe('Prompt 27 B.1 (24.1): the ship speaks for itself', () => {
  it('says nothing when it knows nothing', () => {
    expect(buildShipVoice({ certificates: [], lastFix: null, todayUtc: '2026-12-21', nowMs: NOW }, 'en')).toEqual([]);
  });

  it('names certificates ending within 30 days with exact dates, most urgent first, and leaves the rest out', () => {
    const lines = buildShipVoice(
      {
        certificates: [cert('a', 'other', '2027-01-02'), cert('b', 'other2', '2026-12-10'), cert('c', 'other3', '2027-06-01'), cert('d', 'other4', null)],
        lastFix: null,
        todayUtc: '2026-12-21',
        nowMs: NOW,
      },
      'en'
    );
    expect(lines.map((l) => l.text)).toEqual(['My other2 expired on 2026-12-10, 11 days ago.', 'My other expires in 12 days, on 2027-01-02.']);
    for (const l of lines) expect(l.sources[0].label).toBe('Certificate record entered by the company');
  });

  it('reports the last AIS fix with its time and source, and drops a fix older than 24 hours', () => {
    const moving = buildShipVoice({ certificates: [], lastFix: fix(), todayUtc: '2026-12-21', nowMs: NOW }, 'tr');
    expect(moving[0].text).toBe("Saat 09:34 UTC'de 12.4 knot hızla seyrediyordum.");
    expect(moving[0].sources[0]).toMatchObject({ label: 'CAELUS AIS geçmişi (openwaters)', observedUtc: '2026-12-21T09:34:00Z' });
    const moored = buildShipVoice({ certificates: [], lastFix: fix({ navStatus: 5, sogKn: 0 }), todayUtc: '2026-12-21', nowMs: NOW }, 'en');
    expect(moored[0].text).toBe('At 09:34 UTC I was stopped.');
    const unknownSpeed = buildShipVoice({ certificates: [], lastFix: fix({ sogKn: null, navStatus: null }), todayUtc: '2026-12-21', nowMs: NOW }, 'en');
    expect(unknownSpeed[0].text).toBe('I was last seen at 09:34 UTC.');
    const old = buildShipVoice({ certificates: [], lastFix: fix({ observedUtc: '2026-12-19T09:34:00Z' }), todayUtc: '2026-12-21', nowMs: NOW }, 'en');
    expect(old).toEqual([]);
  });
});
