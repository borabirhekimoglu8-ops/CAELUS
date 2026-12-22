/**
 * Test-only vessel fixtures strictly for deterministic physics, routing, commercial, and
 * classification engine unit tests. Never imported by `src/**`.
 */

import type { ClassificationSocietyId, VerifiedImoVessel } from '../../src/data/imoVesselsRegistry';

/** The fixtures all name their class; a real ship may not. */
type ClassedVessel = VerifiedImoVessel & { classificationSociety: ClassificationSocietyId };

export const TEST_HSC_VESSEL: ClassedVessel = {
  imo: '8607933',
  mmsi: '271000491',
  name: 'İDO EGE',
  operator: 'İstanbul Deniz Otobüsleri (İDO)',
  flag: 'TR',
  vesselClassLabel: 'Yüksek Hızlı Yolcu Katamaranı (SOLAS Bölüm X)',
  hullType: 'catamaran_hsc',
  yearBuilt: 1988,
  builder: 'Fjellstrand AS (Norveç) — 38.8m Catamaran',
  loaMeters: 38.8,
  beamMeters: 9.4,
  draftMeters: 2.05,
  airDraftMeters: 11.2,
  grossTonnage: 431,
  serviceSpeedKnots: 28.5,
  maxSpeedKnots: 32.0,
  paxCapacity: 449,
  carCapacity: 0,
  propulsionSummary: '2 × MTU 16V 396 TE74L Dizel + 2 × KaMeWa 63 SII Su Jeti',
  mainEngineKw: 3960,
  fuelBurnKgPerHourAtService: 760,
  classificationSociety: 'TURK_LOYDU',
  hasVerifiedParticulars: true,
  photoUrl: '/assets/ships/IMO_8607933.webp',
  photoSha256: null,
  photoAttribution: 'ShipSpotting · IMO 8607933',
};

export const TEST_ROPAX_VESSEL: ClassedVessel = {
  imo: '9208679',
  mmsi: '240389000',
  name: 'BLUE STAR MYCONOS',
  operator: 'Attica Group',
  flag: 'GR',
  vesselClassLabel: 'Açık Deniz Ro-Pax Yolcu ve Araç Gemisi',
  hullType: 'monohull_ropax',
  yearBuilt: 2005,
  builder: 'Hellenic Shipyards Skaramagas',
  loaMeters: 141.0,
  beamMeters: 21.0,
  draftMeters: 5.4,
  airDraftMeters: 34.0,
  grossTonnage: 14717,
  serviceSpeedKnots: 25.5,
  maxSpeedKnots: 27.2,
  paxCapacity: 1915,
  carCapacity: 418,
  propulsionSummary: '4 × Wärtsilä 12V38 Konvansiyonel Çift Pervane',
  mainEngineKw: 31680,
  fuelBurnKgPerHourAtService: 5120,
  classificationSociety: 'BUREAU_VERITAS',
  hasVerifiedParticulars: true,
  photoUrl: '/assets/ships/IMO_9208679.webp',
  photoSha256: null,
  photoAttribution: 'VesselFinder · IMO 9208679',
};

export const TEST_CONTAINER_VESSEL: ClassedVessel = {
  imo: '9008603',
  mmsi: '355028000',
  name: 'MSC AMERICA',
  operator: 'Mediterranean Shipping Company (MSC)',
  flag: 'PA',
  vesselClassLabel: 'Okyanus Aşırı Konteyner Gemisi',
  hullType: 'container_ulcv',
  yearBuilt: 1993,
  builder: 'Samsung Heavy Industries (Güney Kore)',
  loaMeters: 243.4,
  beamMeters: 32.2,
  draftMeters: 11.8,
  airDraftMeters: 48.0,
  grossTonnage: 37398,
  serviceSpeedKnots: 21.0,
  maxSpeedKnots: 23.0,
  paxCapacity: 12,
  carCapacity: 0,
  teuCapacity: 3005,
  propulsionSummary: 'Sulzer 7RTA84C İki Zamanlı Ağır Deniz Dizeli',
  mainEngineKw: 26900,
  fuelBurnKgPerHourAtService: 3850,
  classificationSociety: 'DNV',
  hasVerifiedParticulars: true,
  photoUrl: '/assets/ships/IMO_9008603.webp',
  photoSha256: null,
  photoAttribution: 'VesselFinder · IMO 9008603',
};

export const TEST_VESSEL_FIXTURES: readonly ClassedVessel[] = [
  TEST_HSC_VESSEL,
  TEST_ROPAX_VESSEL,
  TEST_CONTAINER_VESSEL,
];
