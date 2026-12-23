/** National maritime administrations by ISO country code, each with its official site. */

/** The day this list was last edited against the official sites. */
export const COUNTRY_AUTHORITIES_AS_OF = '2026-12-14';

export interface CountryAuthorityMeta {
  countryName: string;
  authorityName: string;
  portalUrl: string;
  pscMou: string;
}

export const COUNTRY_AUTHORITIES: Record<string, CountryAuthorityMeta> = {
  TR: {
    countryName: 'Türkiye',
    authorityName: 'T.C. Ulaştırma ve Altyapı Bakanlığı Denizcilik Genel Müdürlüğü & KEGM',
    portalUrl: 'https://denizcilik.uab.gov.tr',
    pscMou: 'Mediterranean & Black Sea MoU',
  },
  GR: {
    countryName: 'Greece',
    authorityName: 'Hellenic Ministry of Maritime Affairs & Insular Policy / Hellenic Coast Guard',
    portalUrl: 'https://www.ynanp.gr',
    pscMou: 'Paris MoU & Mediterranean MoU',
  },
  NL: {
    countryName: 'Netherlands',
    authorityName: 'Human Environment and Transport Inspectorate (ILT) — Ministry of Infrastructure and Water Management',
    portalUrl: 'https://english.ilent.nl/themes/shipping',
    pscMou: 'Paris MoU',
  },
  US: {
    countryName: 'United States',
    authorityName: 'United States Coast Guard (USCG) & U.S. Customs and Border Protection (CBP)',
    portalUrl: 'https://www.dco.uscg.mil',
    pscMou: 'USCG Port State Control Program',
  },
  GB: {
    countryName: 'United Kingdom',
    authorityName: 'Maritime and Coastguard Agency (MCA) — UK Department for Transport',
    portalUrl: 'https://www.gov.uk/government/organisations/maritime-and-coastguard-agency',
    pscMou: 'Paris MoU',
  },
  SG: {
    countryName: 'Singapore',
    authorityName: 'Maritime and Port Authority of Singapore (MPA)',
    portalUrl: 'https://www.mpa.gov.sg',
    pscMou: 'Tokyo MoU',
  },
  DE: {
    countryName: 'Germany',
    authorityName: 'Federal Maritime and Hydrographic Agency (BSH) & BG Verkehr Dienststelle Schiffssicherheit',
    portalUrl: 'https://www.deutsche-flagge.de',
    pscMou: 'Paris MoU',
  },
  FR: {
    countryName: 'France',
    authorityName: "Direction générale des affaires maritimes, de la pêche et de l'aquaculture (DGAMPA)",
    portalUrl: 'https://www.mer.gouv.fr',
    pscMou: 'Paris MoU',
  },
  IT: {
    countryName: 'Italy',
    authorityName: 'Corpo delle Capitanerie di Porto — Guardia Costiera (MIT)',
    portalUrl: 'https://www.guardiacostiera.gov.it',
    pscMou: 'Paris MoU & Mediterranean MoU',
  },
  ES: {
    countryName: 'Spain',
    authorityName: 'Dirección General de la Marina Mercante (DGMM)',
    portalUrl: 'https://www.transportes.gob.es/marina-mercante',
    pscMou: 'Paris MoU',
  },
  BE: {
    countryName: 'Belgium',
    authorityName: 'FPS Mobility and Transport — Directorate-General Shipping',
    portalUrl: 'https://mobilit.belgium.be/en/shipping',
    pscMou: 'Paris MoU',
  },
  MT: {
    countryName: 'Malta',
    authorityName: 'Transport Malta — Merchant Shipping Directorate',
    portalUrl: 'https://www.transport.gov.mt/maritime',
    pscMou: 'Paris MoU & Mediterranean MoU',
  },
  CY: {
    countryName: 'Cyprus',
    authorityName: 'Shipping Deputy Ministry of the Republic of Cyprus',
    portalUrl: 'https://www.dms.gov.cy',
    pscMou: 'Paris MoU & Mediterranean MoU',
  },
  NO: {
    countryName: 'Norway',
    authorityName: 'Norwegian Maritime Authority (Sjøfartsdirektoratet)',
    portalUrl: 'https://www.sdir.no/en/',
    pscMou: 'Paris MoU',
  },
  EG: {
    countryName: 'Egypt',
    authorityName: 'Egyptian Authority for Maritime Safety (EAMS) & Suez Canal Authority (SCA)',
    portalUrl: 'https://www.suezcanal.gov.eg',
    pscMou: 'Mediterranean MoU',
  },
  AE: {
    countryName: 'United Arab Emirates',
    authorityName: 'UAE Ministry of Energy and Infrastructure — Maritime Sector',
    portalUrl: 'https://www.moei.gov.ae',
    pscMou: 'Riyadh MoU',
  },
  JP: {
    countryName: 'Japan',
    authorityName: 'Ministry of Land, Infrastructure, Transport and Tourism (MLIT) — Maritime Bureau',
    portalUrl: 'https://www.mlit.go.jp/maritime/',
    pscMou: 'Tokyo MoU',
  },
  CN: {
    countryName: 'China',
    authorityName: 'China Maritime Safety Administration (China MSA)',
    portalUrl: 'https://www.msa.gov.cn',
    pscMou: 'Tokyo MoU',
  },
  KR: {
    countryName: 'Republic of Korea',
    authorityName: 'Ministry of Oceans and Fisheries (MOF)',
    portalUrl: 'https://www.mof.go.kr',
    pscMou: 'Tokyo MoU',
  },
  PA: {
    countryName: 'Panama',
    authorityName: 'Panama Maritime Authority (AMP) & Panama Canal Authority (ACP)',
    portalUrl: 'https://amp.gob.pa',
    pscMou: 'Viña del Mar Agreement',
  },
  AU: {
    countryName: 'Australia',
    authorityName: 'Australian Maritime Safety Authority (AMSA)',
    portalUrl: 'https://www.amsa.gov.au',
    pscMou: 'Tokyo MoU & Indian Ocean MoU',
  },
  CA: {
    countryName: 'Canada',
    authorityName: 'Transport Canada Marine Safety and Security',
    portalUrl: 'https://tc.canada.ca/en/marine-transportation',
    pscMou: 'Paris MoU & Tokyo MoU',
  },
  BR: {
    countryName: 'Brazil',
    authorityName: 'Diretoria de Portos e Costas (Marinha do Brasil) & ANTAQ',
    portalUrl: 'https://www.marinha.mil.br/dpc/',
    pscMou: 'Viña del Mar Agreement',
  },
};
