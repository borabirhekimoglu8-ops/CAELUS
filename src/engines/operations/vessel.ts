import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { pickLocaleText } from '../../i18n/activeLocale';

/** Empty/unassigned evaluation envelope returned when no vessel is selected (zero hardcoded sample vessel). */
const UNASSIGNED_VESSEL_ENVELOPE: VerifiedImoVessel = {
  imo: '—',
  mmsi: '—',
  get name() {
    return pickLocaleText({ tr: 'Gemi seçilmedi', en: 'No vessel selected' });
  },
  operator: '—',
  flag: '—',
  get vesselClassLabel() {
    return pickLocaleText({ tr: 'Gemi seçilmedi', en: 'No vessel selected' });
  },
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
  /** true: user has not yet selected a vessel from the global /api/vessels registry. */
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
    labelTr: pickLocaleText({
      tr: 'Gemi seçilmedi — küresel IMO sicilinden gemi seçin',
      en: 'No vessel selected — choose a vessel from the global IMO registry',
    }),
  };
}
