import { describe, expect, it } from 'vitest';
import { sortShipLog, vaultLogEntries } from '../../src/views/FleetStudio/studioShipLogs';
import { vaultRecordToStudioShip } from '../../src/views/FleetStudio/studioFleet';
import { computeStudioCameraPresetPosition, stageSeaRadius } from '../../src/views/FleetStudio/FleetStudio3DRoom';
import type { SealedFleetVesselRecord } from '../../src/data/fleetVaultStore';

const rec = {
  imo: '9208679',
  companyId: 'test-lines',
  companyLegalName: 'Test Lines Shipping',
  name: 'Blue Star Myconos',
  flag: 'gr',
  classificationSociety: 'DNV',
  loaMeters: 141,
  beamMeters: 21.5,
  draftMeters: 5.6,
  brandColorHex: '#1E6FD9',
  triangleCount: 44182,
  sizeBytes: 1_682_000,
  glbSha256: 'a'.repeat(64),
  ed25519SignatureHex: 'b'.repeat(128),
  photoPreviewDataUrl: null,
  sealedAtIso: '2026-12-10T22:00:00.000Z',
} as unknown as SealedFleetVesselRecord;

describe('Fleet Studio v7 stage', () => {
  it('maps a vault record to a strip card with its own photo', () => {
    const ship = vaultRecordToStudioShip(rec, 'blob:photo');
    expect(ship).toMatchObject({ id: '9208679', name: 'Blue Star Myconos', flag: 'GR', loaMeters: 141, photoUrl: 'blob:photo', source: 'vault' });
  });

  it('builds ship log entries only from recorded facts, newest first', () => {
    const entries = vaultLogEntries(rec);
    expect(entries.map((e) => e.event)).toEqual(['sealed', 'model']);
    expect(entries[0].signature).toBe('b'.repeat(16));
    expect(vaultLogEntries(null)).toEqual([]);
    const sorted = sortShipLog([
      { id: 'a', atIso: '2026-12-01T00:00:00Z', kind: 'deck', event: 'deck', detail: '', signature: null },
      { id: 'b', atIso: '2026-12-09T00:00:00Z', kind: 'photo', event: 'photo', detail: '', signature: null },
      { id: 'c', atIso: 'not a date', kind: 'photo', event: 'photo', detail: '', signature: null },
    ]);
    expect(sorted.map((e) => e.id)).toEqual(['b', 'a']);
  });

  it('keeps the camera low and the sea plinth sized to the ship', () => {
    const iso = computeStudioCameraPresetPosition('iso', 141, 5.6);
    expect(iso.pos[1]).toBeLessThan(iso.pos[0] * 0.3);
    expect(stageSeaRadius(141)).toBeCloseTo(176.25);
    expect(stageSeaRadius(20)).toBe(48);
  });
});
