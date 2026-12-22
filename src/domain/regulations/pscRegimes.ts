import pscData from './pscRegimes.json';

export type PscRegimeId =
  | 'paris_mou'
  | 'tokyo_mou'
  | 'mediterranean_mou'
  | 'black_sea_mou'
  | 'indian_ocean_mou'
  | 'abuja_mou'
  | 'caribbean_mou'
  | 'vina_del_mar'
  | 'riyadh_mou'
  | 'uscg';

export interface PscRegimeMeta {
  id: PscRegimeId;
  name: string;
  region: string;
  sourceUrl: string;
}

export interface PscCountryEntry {
  iso2: string;
  countryName: string;
  regimes: PscRegimeId[];
  sourceUrl: string;
}

export interface ResolvedPscCountry extends PscCountryEntry {
  regimeDetails: PscRegimeMeta[];
  regimeLabel: string;
}

const REGIMES = pscData.regimes as Record<PscRegimeId, PscRegimeMeta>;
const COUNTRIES = pscData.countries as PscCountryEntry[];
const BY_ISO2 = new Map<string, PscCountryEntry>(
  COUNTRIES.map((c) => [c.iso2.toUpperCase(), c])
);

export const PSC_DATA_VERSION = pscData.version;
export const PSC_UPDATED_UTC = pscData.updatedUtc;
export const PSC_ALL_REGIMES: readonly PscRegimeMeta[] = Object.values(REGIMES);
export const PSC_ALL_COUNTRIES: readonly PscCountryEntry[] = COUNTRIES;

export function lookupPscByIso2(iso2Raw: string | null | undefined): ResolvedPscCountry | null {
  const iso2 = (iso2Raw || '').trim().toUpperCase();
  const entry = BY_ISO2.get(iso2);
  if (!entry) return null;
  const regimeDetails = entry.regimes
    .map((id) => REGIMES[id])
    .filter((r): r is PscRegimeMeta => Boolean(r));
  return {
    ...entry,
    regimeDetails,
    regimeLabel: regimeDetails.map((r) => r.name).join(' & '),
  };
}
