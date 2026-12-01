import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';

/** Gemi seçilmediğinde dönen boş/atanmamış değerlendirme zarfı (sıfır sabit/örnek gemi). */
const UNASSIGNED_VESSEL_ENVELOPE: VerifiedImoVessel = {
  imo: '—',
  mmsi: '—',
  name: 'Gemi seçilmedi',
  operator: '—',
  flag: '—',
  vesselClassLabel: 'Gemi seçilmedi',
  hullType: 'monohull_ropax',
  yearBuilt: 0,
  builder: '—',
  loaMeters: 0,
  beamMeters: 0,
  draftMeters: 0,
  airDraftMeters: 0,
  grossTonnage: 0,
  serviceSpeedKnots: 0,
  maxSpeedKnots: 0,
  paxCapacity: 0,
  carCapacity: 0,
  propulsionSummary: '—',
  mainEngineKw: 0,
  fuelBurnKgPerHourAtService: 0,
  classificationSociety: 'DNV',
  hasVerifiedParticulars: false,
  photoUrl: '',
  photoSha256: null,
  photoAttribution: '—',
};

export interface OpsVessel {
  vessel: VerifiedImoVessel;
  /** true: kullanıcı henüz küresel /api/vessels sicilinden gemi seçmedi. */
  isDefault: boolean;
  labelTr: string;
}

export function resolveOpsVessel(selected: VerifiedImoVessel | null | undefined): OpsVessel {
  if (selected) {
    return { vessel: selected, isDefault: false, labelTr: `${selected.name} · IMO ${selected.imo}` };
  }
  return {
    vessel: UNASSIGNED_VESSEL_ENVELOPE,
    isDefault: true,
    labelTr: 'Gemi seçilmedi — küresel IMO sicilinden gemi seçin',
  };
}
