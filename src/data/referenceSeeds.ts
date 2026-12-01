import iacsJson from '../../data/seeds/iacs_classification_societies.json';
import flagStatesJson from '../../data/seeds/flag_states_paris_tokyo_mou.json';
import imoRegsJson from '../../data/seeds/imo_regulations_schema.json';
import seedManifestJson from '../../data/seeds/seed_manifest.json';

export interface SeedUnlocodePortRecord {
  unlocode: string;
  name: string;
  nameAscii: string;
  country: string;
  subdivision: string;
  continent: 'EU' | 'AS' | 'NA' | 'SA' | 'AF' | 'OC';
  lat: number;
  lon: number;
  functionCode: string;
  status: string;
  ecaZone: boolean;
  schengenGate: boolean;
  smdgTerminals: number;
}

export interface IacsSocietySeedRecord {
  iacsCode: string;
  shortName: string;
  fullName: string;
  headquartersCity: string;
  headquartersCountry: string;
  foundedYear: number;
  iacsFullMember: boolean;
  iacsMemberSinceYear: number;
  euRoRecognized: boolean;
  specialSurveyCycleYears: number;
  intermediateSurveyWindowMonths: [number, number];
  annualSurveyWindowMonths: number;
  drydockMaxIntervalMonths: number;
  hullNotationPrefix: string;
  machineryNotationPrefix: string;
  annualFeeIndex: number;
}

export type MouPerformanceList = 'white' | 'grey' | 'black';

export interface FlagStateMouSeedRecord {
  iso2: string;
  iso3: string;
  countryNameTr: string;
  countryNameEn: string;
  mmsiMidPrefixes: number[];
  parisMouList: MouPerformanceList;
  parisExcessFactor: number;
  tokyoMouList: MouPerformanceList;
  tokyoExcessFactor: number;
  uscgQualship21: boolean;
  registryCategory: string;
  detentionRiskWeight: number;
}

export interface ImoRegulationSeedRecord {
  ruleId: string;
  convention: string;
  chapterOrAnnex: string;
  titleTr: string;
  mandatoryParameter: string;
  comparator: '>=' | '<=' | '==' | '<' | '>';
  thresholdValue: number;
  unit: string;
  appliesToAllSeagoing: boolean;
  effectiveDateIso: string;
  enforcementBody: string;
}

export const IACS_SOCIETIES_SEED: readonly IacsSocietySeedRecord[] =
  iacsJson as unknown as IacsSocietySeedRecord[];

export const FLAG_STATES_MOU_SEED: readonly FlagStateMouSeedRecord[] =
  flagStatesJson as unknown as FlagStateMouSeedRecord[];

export const IMO_REGULATIONS_SCHEMA_SEED: readonly ImoRegulationSeedRecord[] =
  imoRegsJson as unknown as ImoRegulationSeedRecord[];

export const REFERENCE_SEED_MANIFEST = seedManifestJson;

export function getFlagStateByIsoOrMmsi(query: string | number): FlagStateMouSeedRecord | undefined {
  if (typeof query === 'number') {
    const mid = Number(String(query).slice(0, 3));
    return FLAG_STATES_MOU_SEED.find((f) => f.mmsiMidPrefixes.includes(mid));
  }
  const clean = query.trim().toUpperCase();
  if (/^\d{3,9}$/.test(clean)) {
    const mid = Number(clean.slice(0, 3));
    return FLAG_STATES_MOU_SEED.find((f) => f.mmsiMidPrefixes.includes(mid));
  }
  return FLAG_STATES_MOU_SEED.find((f) => f.iso2 === clean || f.iso3 === clean);
}

export function getIacsSocietyByCode(code: string): IacsSocietySeedRecord | undefined {
  const upper = code.trim().toUpperCase();
  return IACS_SOCIETIES_SEED.find(
    (s) => s.iacsCode === upper || s.shortName.toUpperCase() === upper
  );
}

export function evaluateImoRuleCheck(ruleId: string, measuredValue: number): {
  passed: boolean;
  rule: ImoRegulationSeedRecord | undefined;
} {
  const rule = IMO_REGULATIONS_SCHEMA_SEED.find((r) => r.ruleId === ruleId);
  if (!rule) return { passed: true, rule: undefined };
  let passed = true;
  switch (rule.comparator) {
    case '>=':
      passed = measuredValue >= rule.thresholdValue;
      break;
    case '<=':
      passed = measuredValue <= rule.thresholdValue;
      break;
    case '<':
      passed = measuredValue < rule.thresholdValue;
      break;
    case '>':
      passed = measuredValue > rule.thresholdValue;
      break;
    case '==':
      passed = Math.abs(measuredValue - rule.thresholdValue) < 1e-6;
      break;
  }
  return { passed, rule };
}
