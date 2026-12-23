import { describe, expect, it } from 'vitest';
import {
  normalizeFlagIso3166,
  sealedRecordToVerifiedImoVessel,
  toCarbonVesselFleetRecord,
  type SealedFleetVesselRecord,
} from '../../src/data/fleetVaultStore';
import { vesselCategoryFromShipTypeText } from '../../src/domain/onboarding/shipTypeText';
import { formatVesselMetric, mapApiVesselToVerifiedImoVessel } from '../../src/data/imoVesselsRegistry';

const record: SealedFleetVesselRecord = {
  imo: '9074729',
  companyId: 'fleet-9074729',
  companyLegalName: 'Fleet',
  companyHomePortUnLocode: 'GRPIR',
  brandColorHex: '#071729',
  accentColorHex: '#C4A66F',
  companyLogoDataUrl: null,
  name: 'Diamond A',
  mmsi: '',
  flag: 'PW',
  classificationSociety: null,
  hullArchetype: 'CARGO_TANKER',
  loaMeters: 159.9,
  beamMeters: 24.6,
  draftMeters: 9.1,
  serviceSpeedKnots: 0,
  paxCapacity: 0,
  carCapacity: 0,
  flipBowZ: false,
  glbSourceMode: 'PARAMETRIC_PURE',
  photoAssetSha256: null,
  glbSha256: 'a'.repeat(64),
  openUsdSha256: 'b'.repeat(64),
  executionTier: 'CPU_NATIVE_INT8',
  triangleCount: 100,
  sizeBytes: 1000,
  generationMs: 1,
  adaSparkGateVerified: true,
  ed25519SignatureHex: '',
  photoPreviewDataUrl: null,
  sealedAtIso: '2026-12-22T03:00:00.000Z',
};

describe('a saved ship shows only values that have a source', () => {
  it('leaves everything nobody gave unknown', () => {
    const vessel = sealedRecordToVerifiedImoVessel(record);
    expect(vessel).toMatchObject({
      yearBuilt: 0,
      grossTonnage: 0,
      airDraftMeters: 0,
      serviceSpeedKnots: 0,
      maxSpeedKnots: 0,
      mainEngineKw: 0,
      fuelBurnKgPerHourAtService: 0,
      builder: '—',
      propulsionSummary: '—',
      classificationSociety: null,
    });
    expect(formatVesselMetric(vessel, vessel.mainEngineKw, 0, 'kW')).toBe('—');
    expect(formatVesselMetric(vessel, vessel.loaMeters, 1, 'm')).toBe('159.9 m');
  });

  it('keeps the values that were given', () => {
    expect(
      sealedRecordToVerifiedImoVessel({
        ...record,
        yearBuilt: 1996,
        grossTonnage: 15899,
        serviceSpeedKnots: 13.5,
        classificationSociety: 'RINA',
      }),
    ).toMatchObject({ yearBuilt: 1996, grossTonnage: 15899, serviceSpeedKnots: 13.5, classificationSociety: 'RINA' });
  });

  it('does not call a ship of unknown type a tanker, or an unknown flag Turkish', () => {
    expect(sealedRecordToVerifiedImoVessel({ ...record, shipTypeText: null, flag: '', companyLegalName: '' })).toMatchObject({
      vesselClassLabel: '—',
      shipTypeUnknown: true,
      flag: '—',
      operator: '—',
    });
    expect(sealedRecordToVerifiedImoVessel({ ...record, shipTypeText: 'container ship' })).toMatchObject({
      vesselClassLabel: 'container ship',
      hullType: 'container_ulcv',
      shipTypeUnknown: false,
    });
    expect(sealedRecordToVerifiedImoVessel(record)).toMatchObject({ vesselClassLabel: 'CARGO TANKER', shipTypeUnknown: false });
    expect(normalizeFlagIso3166('')).toBe('');
    expect(() => toCarbonVesselFleetRecord({ ...record, classificationSociety: 'RINA', flag: '' })).toThrow('VESSEL_FLAG_UNKNOWN');
  });

  it('reads the hull category from the registry type and guesses nothing else', () => {
    expect(
      ['oil tanker', 'LNG carrier', 'container ship', 'bulk carrier', 'ferry ship', 'high-speed craft', 'ship', '', null].map(
        vesselCategoryFromShipTypeText,
      ),
    ).toEqual(['product_tanker', 'lng_carrier', 'container_ulcv', 'bulk_carrier', 'monohull_ropax', 'catamaran_hsc', null, null, null]);
  });

  it('never sends the daemon a class it was not given', () => {
    expect(() => toCarbonVesselFleetRecord(record)).toThrow('VESSEL_CLASS_UNKNOWN');
  });

  it('does not give registry ships a class either', () => {
    expect(mapApiVesselToVerifiedImoVessel({ imo: '9074729', name: 'Diamond A' })?.classificationSociety).toBeNull();
  });
});
