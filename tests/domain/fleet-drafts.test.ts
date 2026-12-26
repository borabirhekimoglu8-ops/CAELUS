import { describe, expect, it } from 'vitest';
import { draftDedupeKey, prepareFleetDrafts, proposeNextLeg, unlocodeFromAisDestination } from '../../src/domain/fleet/fleetDrafts';
import type { ShipCertificate } from '../../src/domain/portEntry/certificateTracker';

function cert(imo: string, kind: string, expiresOn: string | null, extra: Partial<ShipCertificate> = {}): ShipCertificate {
  return { id: `${imo}-${kind}-${expiresOn}`, imo, kind, customTitle: null, number: null, issuedBy: null, issuedOn: null, expiresOn, createdAtUtc: '2026-01-01T00:00:00Z', ...extra };
}

const PORTS = new Set(['GRPIR', 'TRIST', 'TRMER']);

describe('self-preparing fleet drafts (Prompt 27 B.2 / 24.2)', () => {
  const ships = [
    { id: 'shp_aaaa', imo: '9074729', mmsi: '271000777', status: 'active' },
    { id: 'shp_bbbb', imo: '9176187', mmsi: null, status: 'active' },
    { id: 'shp_cccc', imo: '9100000', mmsi: '271000999', status: 'sold' },
  ];

  it('drafts a renewal for the newest certificate of a kind that ends within 30 days, and nothing else', () => {
    const drafts = prepareFleetDrafts({
      ships,
      certificates: [
        cert('9074729', 'smc', '2026-12-30'), // 9 days: draft
        cert('9074729', 'smc', '2025-12-30'), // older one of the same kind: ignored
        cert('9074729', 'iopp', '2027-06-01'), // far away: no draft
        cert('9176187', 'other', '2026-12-01', { customTitle: 'Gas-free certificate' }), // ended 20 days ago: draft
        cert('9176187', 'mlc', null), // no date: no draft
        cert('9100000', 'smc', '2026-12-25'), // sold ship: no draft
      ],
      sightings: [],
      portCalls: [],
      knownPorts: PORTS,
      todayUtc: '2026-12-21',
    });
    expect(drafts).toEqual([
      { kind: 'cert_renewal', ship_id: 'shp_aaaa', payload: { certificate_kind: 'smc', certificate_title: null, expires_on: '2026-12-30' } },
      { kind: 'cert_renewal', ship_id: 'shp_bbbb', payload: { certificate_kind: 'other', certificate_title: 'Gas-free certificate', expires_on: '2026-12-01' } },
    ]);
  });

  it('drafts an agency request only when the newest AIS destination is a UN/LOCODE', () => {
    const base = { ships, certificates: [], portCalls: [], knownPorts: PORTS, todayUtc: '2026-12-21' };
    const one = prepareFleetDrafts({
      ...base,
      sightings: [
        { mmsi: '271000777', destination: 'GR PIR', reportedAtUtc: '2026-12-21T10:00:00Z', source: 'openwaters' },
        { mmsi: '271000777', destination: 'TRIST', reportedAtUtc: '2026-12-20T10:00:00Z', source: 'openwaters' },
        { mmsi: '271000999', destination: 'TRMER', reportedAtUtc: '2026-12-21T10:00:00Z', source: 'openwaters' },
      ],
    });
    expect(one).toEqual([
      { kind: 'agency_request', ship_id: 'shp_aaaa', payload: { port_unlocode: 'GRPIR', ais_destination: 'GR PIR', reported_at: '2026-12-21T10:00:00Z', source: 'openwaters' } },
    ]);
    const none = prepareFleetDrafts({ ...base, sightings: [{ mmsi: '271000777', destination: 'ISTANBUL', reportedAtUtc: '2026-12-21T10:00:00Z', source: 'openwaters' }] });
    expect(none).toEqual([]);
  });

  it('reads UN/LOCODEs from AIS text without guessing from place names', () => {
    expect(unlocodeFromAisDestination('TRIST', PORTS)).toBe('TRIST');
    expect(unlocodeFromAisDestination('tr-ist', PORTS)).toBe('TRIST');
    expect(unlocodeFromAisDestination('TRIST>GRPIR', PORTS)).toBe('GRPIR');
    expect(unlocodeFromAisDestination('PIRAEUS', PORTS)).toBeNull();
    expect(unlocodeFromAisDestination('', PORTS)).toBeNull();
    // Five-letter place names seen in live AIS on 22 Dec 2026; none is a UN/LOCODE.
    for (const name of ['TUZLA', 'GOCEK', 'MILOS', 'LIMAS', 'VOLOS']) expect(unlocodeFromAisDestination(name, PORTS)).toBeNull();
    expect(unlocodeFromAisDestination('TRIST', new Set())).toBeNull();
    expect(draftDedupeKey({ kind: 'agency_request', ship_id: 'shp_aaaa', payload: { port_unlocode: 'GRPIR', ais_destination: 'x', reported_at: 'y', source: 'z' } })).toBe('agency:shp_aaaa:GRPIR');
  });

  it('proposes the next leg from the port calls the ship itself made', () => {
    const call = (unlocode: string, day: string) => ({ mmsi: '271000777', unlocode, arrivedUtc: `2026-12-${day}T06:00:00Z` });
    const calls = [call('TRIST', '10'), call('GRPIR', '12'), call('TRIST', '14'), call('GRPIR', '16'), call('TRIST', '20')];
    const fromCalls = { origin_unlocode: 'TRIST', destination_unlocode: 'GRPIR', last_call_at: '2026-12-20T06:00:00Z', basis: 'own_calls', times_sailed: 2, legs_from_origin: 2 };
    expect(proposeNextLeg(calls, null, '2026-12-21')).toEqual(fromCalls);
    // Its AIS message wins over the habit, and the count then says how often it sailed there.
    expect(proposeNextLeg(calls, 'TRMER', '2026-12-21')).toEqual({ ...fromCalls, destination_unlocode: 'TRMER', basis: 'ais', times_sailed: 0 });
    // Already there, seen too long ago, sailed only once, no clear habit, or no calls: nothing is proposed.
    expect(proposeNextLeg(calls, 'TRIST', '2026-12-21')).toBeNull();
    expect(proposeNextLeg(calls, null, '2027-01-10')).toBeNull();
    expect(proposeNextLeg(calls.slice(2), null, '2026-12-21')).toBeNull();
    expect(proposeNextLeg([call('TRIST', '02'), call('TRMER', '04'), call('TRIST', '06'), call('TRMER', '08'), ...calls], null, '2026-12-21')).toBeNull();
    expect(proposeNextLeg([], 'GRPIR', '2026-12-21')).toBeNull();
  });

  it('ignores an AIS destination sent before the last port call: the ship may have reached it since', () => {
    const drafts = prepareFleetDrafts({
      ships,
      certificates: [],
      knownPorts: PORTS,
      todayUtc: '2026-12-21',
      sightings: [{ mmsi: '271000777', destination: 'TRMER', reportedAtUtc: '2026-12-19T10:00:00Z', source: 'openwaters' }],
      portCalls: [{ mmsi: '271000777', unlocode: 'TRIST', arrivedUtc: '2026-12-20T06:00:00Z' }],
    });
    expect(drafts.map((d) => d.kind)).toEqual(['agency_request']);
  });
});
